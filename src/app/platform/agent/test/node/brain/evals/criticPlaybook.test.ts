/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { closeStorage, openStorage, type OpenStorageResult } from "@app/storage";
import { afterEach, describe, expect, it } from "vitest";
import type { BrainSignalCategory } from "@app/storage";
import { recordFileEdit, recordVerification, resetWorkingMemory } from "../../../../../../code/electronMain/host/context/sessionTracker";
import { KnowledgeService } from "../../../../node/brain/memory/knowledgeService";
import { createBrainStorageFromDriver } from "../../../../node/brain/runtimeStore";
import { CriticGateEvaluator, shouldRunCriticGate } from "../../../../node/brain/evals/criticGate";
import { createPlaybookRecallProcessor, StrategyPlaybookService } from "../../../../node/brain/evals/strategyPlaybook";

const tempDirs: string[] = [];

async function makeTempBrain(): Promise<{ opened: OpenStorageResult; bundle: ReturnType<typeof createBrainStorageFromDriver> }> {
  const dir = mkdtempSync(join(tmpdir(), "app-p5-"));
  tempDirs.push(dir);
  const opened = await openStorage({ filePath: join(dir, "brain.sqlite"), appVersion: "test" });
  return { opened, bundle: createBrainStorageFromDriver(opened.driver) };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("Phase 5 CriticGate, StrategyPlaybook & Visual Eval Parity", () => {
  it("skips read-only Q&A turns and catches unverified edits with bounded retries + brain_scores", async () => {
    const { opened, bundle } = await makeTempBrain();
    const ws = mkdtempSync(join(tmpdir(), "app-critic-ws-"));
    tempDirs.push(ws);
    resetWorkingMemory(ws);

    try {
      const critic = new CriticGateEvaluator(bundle.ops);

      // 1. Read-only Q&A skips immediately
      expect(
        shouldRunCriticGate({
          sessionId: "s1",
          threadId: "t1",
          runId: "r1",
          cwd: ws,
          lastAssistantText: "Sure, here is how SQLite WAL works.",
          messages: [{ role: "user", content: "Explain WAL", timestamp: 1 }],
        }),
      ).toBe(false);

      const skipped = await critic.evaluate({
        sessionId: "s1",
        threadId: "t1",
        runId: "r1",
        cwd: ws,
        lastAssistantText: "Sure, here is how SQLite WAL works.",
        messages: [{ role: "user", content: "Explain WAL", timestamp: 1 }],
      });
      expect(skipped.evaluated).toBe(false);
      expect(skipped.skippedReason).toBe("read_only_turn");

      // 2. Edited file without verification fails critic gate (first try) & logs to brain_scores
      recordFileEdit(ws, "src/auth.ts");
      const failVerdict = await critic.evaluate({
        sessionId: "s1",
        threadId: "t1",
        runId: "r2",
        cwd: ws,
        lastAssistantText: "Done!",
        messages: [{ role: "user", content: "Fix auth", timestamp: 2 }],
      });
      expect(failVerdict.evaluated).toBe(true);
      expect(failVerdict.passed).toBe(false);
      expect(failVerdict.missingChecks.length).toBeGreaterThan(0);

      const scores = bundle.ops.listScores({ scorerId: "critic-gate" });
      expect(scores).toHaveLength(1);
      expect(scores[0]?.passed).toBe(false);

      // 3. After recording passing verification, critic gate passes cleanly
      recordVerification(ws, { tool: "vitest", ok: true, summary: "passed 4/4" });
      const passVerdict = await critic.evaluate({
        sessionId: "s1",
        threadId: "t1",
        runId: "r3",
        cwd: ws,
        lastAssistantText: "Fixed auth and ran vitest (4/4 passing).",
        messages: [{ role: "user", content: "Fix auth", timestamp: 3 }],
      });
      expect(passVerdict.evaluated).toBe(true);
      expect(passVerdict.passed).toBe(true);

      // 4. Read-only / scratch-script session (no edited workspace files) skips critic even with tool errors
      resetWorkingMemory(ws);
      const roSkipped = await critic.evaluate({
        sessionId: "s1",
        threadId: "t1",
        runId: "r4",
        cwd: ws,
        lastAssistantText: "Diagnostic report finished.",
        messages: [
          { role: "user", content: "Investigate logs", timestamp: 4 },
          { role: "toolResult", toolName: "write", content: [], isError: false, timestamp: 5 } as never,
          { role: "toolResult", toolName: "powershell", content: [], isError: false, timestamp: 6 } as never,
        ],
      });
      expect(roSkipped.evaluated).toBe(false);
      expect(roSkipped.skippedReason).toBe("read_only_turn");
    } finally {
      resetWorkingMemory(ws);
      await closeStorage(opened);
    }
  });

  it("persists winning plan/tool playbooks and anti-patterns and recalls <strategyPlaybook> signals", async () => {
    const { opened, bundle } = await makeTempBrain();
    const ws = "C:/projects/app-playbook-demo";
    try {
      const knowledge = new KnowledgeService(bundle.knowledge);
      const playbooks = new StrategyPlaybookService(knowledge, bundle.ops);

      await playbooks.recordOutcome({
        sessionId: "s-pb",
        threadId: "t-pb",
        runId: "r-win",
        cwd: ws,
        taskPrompt: "Refactor Electron preload IPC contract cleanly",
        toolsUsed: ["impactAnalysis", "astRefs", "edit", "testRun"],
        passed: true,
        verificationCmd: "pnpm.cmd run build",
      });
      await playbooks.recordOutcome({
        sessionId: "s-pb",
        threadId: "t-pb",
        runId: "r-fail",
        cwd: ws,
        taskPrompt: "Add Electron preload channel without rebuilding preload",
        toolsUsed: ["edit"],
        passed: false,
        failureLesson: "Must add channel to electronPreload allowlist before renderer call",
      });

      const processor = createPlaybookRecallProcessor(playbooks);
      const signals: Array<{ category: BrainSignalCategory; tagName?: string; contents: string }> = [];
      await processor.processInput?.({
        threadId: "t-pb",
        sessionId: "s-pb",
        cwd: ws,
        runId: "r-next",
        retryCount: 0,
        systemPrompt: "sys",
        prompt: "Update Electron preload IPC contract",
        state: {},
        abort: () => {
          throw new Error("aborted");
        },
        messages: [{ role: "user", content: "Update Electron preload IPC contract", timestamp: 1 }],
        sendSignal: async (sig) => {
          signals.push(sig);
        },
      });
      expect(signals).toHaveLength(1);
      expect(signals[0]?.tagName).toBe("strategyPlaybook");
      expect(signals[0]?.contents).toContain("impactAnalysis -> astRefs -> edit -> testRun");
    } finally {
      await closeStorage(opened);
    }
  });
});
