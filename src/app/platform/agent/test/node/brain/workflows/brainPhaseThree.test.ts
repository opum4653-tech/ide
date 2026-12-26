/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { closeStorage, openStorage, type OpenStorageResult } from "@app/storage";
import { afterEach, describe, expect, it } from "vitest";
import { createBrainStorageFromDriver } from "../../../../node/brain/runtimeStore";
import { createDurableWorkflow, createWorkflowStep } from "../../../../node/brain/workflows/workflowEngine";

const tempDirs: string[] = [];

async function makeTempStorage(): Promise<OpenStorageResult> {
  const dir = mkdtempSync(join(tmpdir(), "app-brain-p3-"));
  tempDirs.push(dir);
  return openStorage({ filePath: join(dir, "brain.sqlite"), appVersion: "test" });
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("Phase 3 DurableWorkflow & RunJournal Suspend/Resume", () => {
  it("runs sequential, parallel, and dowhile steps, suspends cleanly, and resumes across restarts", async () => {
    const opened = await makeTempStorage();
    try {
      const bundle = createBrainStorageFromDriver(opened.driver);
      let stepOneRuns = 0;

      const buildWorkflow = () =>
        createDurableWorkflow<{ goal: string }, { approved: boolean; loops: number }>(
          "plan-execute",
          bundle.workflows,
        )
          .then(
            createWorkflowStep({
              id: "analyze",
              execute: async ({ inputData }) => {
                stepOneRuns += 1;
                return { plan: `Plan for ${inputData.goal}` };
              },
            }),
          )
          .then(
            createWorkflowStep({
              id: "approval",
              execute: async ({ getStepResult, resumeData, suspend, setState }) => {
                if (!resumeData) {
                  const analysis = getStepResult<{ plan: string }>("analyze");
                  suspend({ prompt: `Approve ${analysis?.plan}?` });
                }
                setState({ approved: Boolean((resumeData as { ok?: boolean }).ok) });
                return { approved: true };
              },
            }),
          )
          .dowhile(
            "retry-loop",
            createWorkflowStep({
              id: "iterate",
              execute: async ({ state, setState }) => {
                const nextLoops = (state.loops ?? 0) + 1;
                setState({ loops: nextLoops });
                return { loops: nextLoops };
              },
            }),
            ({ state }) => (state.loops ?? 0) < 2,
          )
          .parallel([
            createWorkflowStep({
              id: "lint",
              execute: async () => ({ lintOk: true }),
            }),
            createWorkflowStep({
              id: "test",
              execute: async () => ({ testOk: true }),
            }),
          ]);

      const wf1 = buildWorkflow();
      const firstRun = await wf1.start({
        runId: "wf-run-1",
        threadId: "t-1",
        inputData: { goal: "Ship Brain" },
        initialState: { approved: false, loops: 0 },
      });

      expect(firstRun.status).toBe("suspended");
      if (firstRun.status === "suspended") {
        expect(firstRun.suspendedStepId).toBe("approval");
        expect(firstRun.suspendPayload).toEqual({ prompt: "Approve Plan for Ship Brain?" });
      }
      expect(bundle.workflows.listRecoverableRuns("t-1")).toHaveLength(1);

      // Re-instantiate workflow (simulating app restart) and resume
      const wf2 = buildWorkflow();
      const resumed = await wf2.resume({
        runId: "wf-run-1",
        stepId: "approval",
        resumeData: { ok: true },
      });

      expect(stepOneRuns).toBe(1); // Already completed step was NOT re-executed!
      expect(resumed.status).toBe("success");
      if (resumed.status === "success") {
        expect(resumed.state).toEqual({ approved: true, loops: 2 });
        expect(resumed.result).toEqual({ lint: { lintOk: true }, test: { testOk: true } });
      }
      expect(bundle.workflows.listRecoverableRuns("t-1")).toHaveLength(0);
    } finally {
      await closeStorage(opened);
    }
  });
});
