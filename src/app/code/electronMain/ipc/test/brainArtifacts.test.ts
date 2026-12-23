/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { brainDir } from "@app/storage";
import { listBrainArtifacts, readBrainArtifact, saveBrainArtifact } from "../brainArtifacts";
import { syncBrainTaskMarkdown, writeBrainMarkdown } from "../../../../../../packages/agents/brain/src/workflows/brainFiles";

const originalAgentDir = process.env.APP_AGENT_DIR;
const createdTempDirs: string[] = [];

afterEach(() => {
  if (originalAgentDir === undefined) {
    delete process.env.APP_AGENT_DIR;
  } else {
    process.env.APP_AGENT_DIR = originalAgentDir;
  }
  while (createdTempDirs.length > 0) {
    const dir = createdTempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("Per-session brain artifact storage and IPC helpers", () => {
  it("stores implementation_plan.md, task.md, and walkthrough.md under brain/<sessionId>/ and blocks escapes", async () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "nin-brain-test-"));
    createdTempDirs.push(tempRoot);
    process.env.APP_AGENT_DIR = join(tempRoot, "runtime");

    const sessionId = "sess-alpha-123";
    const expectedDir = brainDir(sessionId);
    expect(expectedDir).toBe(join(tempRoot, "brain", sessionId));

    const planPath = await writeBrainMarkdown(sessionId, "implementation_plan.md", "# Auth Plan\n\n- Step 1");
    const taskPath = syncBrainTaskMarkdown(sessionId, [
      { id: "t1", content: "Inspect auth flow", activeForm: "Inspecting auth flow", status: "completed", blockedBy: [] },
      { id: "t2", content: "Update token refresh", activeForm: "Updating token refresh", status: "in_progress", blockedBy: ["t1"] },
    ]);
    const walkthroughPath = await writeBrainMarkdown(sessionId, "walkthrough.md", "# Walkthrough\n\nDone.");

    expect(planPath).toBe(join(expectedDir, "implementation_plan.md"));
    expect(taskPath).toBe(join(expectedDir, "task.md"));
    expect(walkthroughPath).toBe(join(expectedDir, "walkthrough.md"));

    const items = await listBrainArtifacts(sessionId);
    expect(items.map((item) => item.name).sort()).toEqual([
      "implementation_plan.md",
      "task.md",
      "walkthrough.md",
    ]);

    const readPlan = await readBrainArtifact(planPath, sessionId);
    expect(readPlan.kind).toBe("plan");
    expect(readPlan.title).toBe("Auth Plan");
    expect(readPlan.content).toContain("# Auth Plan");

    await saveBrainArtifact(planPath, "# Auth Plan\n\n- Step 1\n- Step 2\n");
    const updatedPlan = await readBrainArtifact(planPath, sessionId);
    expect(updatedPlan.content).toContain("- Step 2");

    await expect(readBrainArtifact(join(tempRoot, "secret.md"), sessionId)).rejects.toThrow(/outside per-session brain directory/);
    await expect(saveBrainArtifact(join(tempRoot, "secret.md"), "oops")).rejects.toThrow(/outside per-session brain directory/);
  });
});
