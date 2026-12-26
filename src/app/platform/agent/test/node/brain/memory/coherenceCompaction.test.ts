/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { closeStorage, openStorage, ThreadStateRevisionError, type OpenStorageResult } from "@app/storage";
import { afterEach, describe, expect, it } from "vitest";
import {
  getWorkingMemorySnapshot,
  hydrateWorkingMemoryFromDurable,
  recordFileEdit,
  resetWorkingMemory,
} from "../../../../../../code/electronMain/host/context/sessionTracker";
import { DurableGoalStore } from "../../../../node/brain/goal/goalStore";
import { createBrainStorageFromDriver } from "../../../../node/brain/runtimeStore";
import {
  markCompactionCompleted,
  resetCompactionWatchdogForTests,
  runBoundedCompaction,
  shouldSkipRedundantCompaction,
} from "../../../../node/brain/memory/compactionWatchdog";
import { getWindowCoherenceBus, runWithRevisionCasRetry } from "../../../../node/brain/memory/windowCoherence";
import { WorkingMemoryManager } from "../../../../node/brain/memory/workingMemory";

const tempDirs: string[] = [];

async function makeTempStorage(): Promise<OpenStorageResult> {
  const dir = mkdtempSync(join(tmpdir(), "app-coherence-"));
  tempDirs.push(dir);
  return openStorage({ filePath: join(dir, "brain.sqlite"), appVersion: "test" });
}

afterEach(() => {
  getWindowCoherenceBus().reset();
  resetCompactionWatchdogForTests();
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("P3.2 Unified Compaction Watchdog & Multi-Window Revision Coherence", () => {
  it("hydrates sessionTracker working memory from durable storage without wiping existing entries", () => {
    const cwd = "C:/workspace/project";
    resetWorkingMemory(cwd);
    hydrateWorkingMemoryFromDurable(cwd, {
      editedFiles: ["src/main.ts", "src/utils.ts"],
      verifications: [{ tool: "vitest", ok: true, summary: "3 passed", at: 1000 }],
      recentFailures: [{ tool: "tsc", summary: "TS2322", at: 1100 }],
    });
    const hydrated = getWorkingMemorySnapshot(cwd);
    expect(hydrated.editedFiles).toEqual(["src/main.ts", "src/utils.ts"]);
    expect(hydrated.verifications).toHaveLength(1);
    expect(hydrated.recentFailures).toHaveLength(1);

    // Subsequent edit merges cleanly and redundant hydration does not duplicate records
    recordFileEdit(cwd, "src/index.ts");
    hydrateWorkingMemoryFromDurable(cwd, {
      editedFiles: ["src/main.ts"],
      verifications: [{ tool: "vitest", ok: false, summary: "1 failed", at: 1200 }],
    });
    const after = getWorkingMemorySnapshot(cwd);
    expect(after.editedFiles).toEqual(["src/main.ts", "src/utils.ts", "src/index.ts"]);
    expect(after.verifications).toHaveLength(1);
    resetWorkingMemory(cwd);
  });

  it("retries ThreadStateRevisionError in CAS helpers and broadcasts coherence notices", async () => {
    let attempts = 0;
    const result = await runWithRevisionCasRetry(async () => {
      attempts += 1;
      if (attempts < 3) {
        throw new ThreadStateRevisionError("thread-cas", "workingMemory", attempts, attempts + 1);
      }
      return "committed";
    });
    expect(result).toBe("committed");
    expect(attempts).toBe(3);

    const opened = await makeTempStorage();
    try {
      const bundle = createBrainStorageFromDriver(opened.driver);
      const notices: Array<{ slotKey: string; revision: number }> = [];
      const unsub = getWindowCoherenceBus().onChange((n) => {
        notices.push({ slotKey: n.slotKey, revision: n.revision });
      });

      const wm = new WorkingMemoryManager(bundle.threadState);
      await wm.update("t-coherence", { editedFiles: ["a.ts"], appendNote: "initial" });
      await Promise.all([
        wm.update("t-coherence", { editedFiles: ["b.ts"], appendNote: "writer-1" }),
        wm.update("t-coherence", { appendNote: "writer-2", activeFocus: "concurrent update" }),
      ]);
      const finalWm = wm.get("t-coherence");
      expect(finalWm?.notes).toEqual(expect.arrayContaining(["initial", "writer-1", "writer-2"]));
      expect(finalWm?.activeFocus).toBe("concurrent update");

      const goals = new DurableGoalStore(bundle.threadState);
      const created = await goals.setObjective("t-coherence", { objective: "Ship P3.2", maxRuns: 10 });
      await goals.updateObjectiveText("t-coherence", "Ship P3.2 verified");
      await goals.updateObjectiveOptions("t-coherence", { maxRuns: 12 });
      const goal = goals.getObjective("t-coherence");
      expect(goal?.objective).toBe("Ship P3.2 verified");
      expect(goal?.maxRuns).toBe(12);

      // Stale commitEvaluation returns superseded instead of overwriting
      const stale = await goals.commitEvaluation("t-coherence", created.revision, created.value.id, created.value);
      expect(stale).toEqual({ committed: false, reason: "superseded" });

      expect(notices.some((n) => n.slotKey === "workingMemory")).toBe(true);
      expect(notices.some((n) => n.slotKey === "goal")).toBe(true);
      unsub();
    } finally {
      await closeStorage(opened);
    }
  });

  it("aborts timed-out compactions cleanly and suppresses redundant rapid re-compaction", async () => {
    let signalAborted = false;
    const timedOut = await runBoundedCompaction(
      async (signal) => {
        signal.addEventListener("abort", () => {
          signalAborted = true;
        });
        await new Promise((resolve) => setTimeout(resolve, 1500));
        return "too-late";
      },
      { timeoutMs: 250, scopeKey: "thread-wd", fallbackValue: "fallback" },
    );
    expect(timedOut.ok).toBe(false);
    expect(timedOut.timedOut).toBe(true);
    expect(timedOut.value).toBe("fallback");
    expect(signalAborted).toBe(true);
    expect(shouldSkipRedundantCompaction("thread-wd")).toBe(false);

    const fast = await runBoundedCompaction(async () => "compacted", {
      timeoutMs: 1000,
      scopeKey: "thread-wd",
    });
    expect(fast.ok).toBe(true);
    expect(fast.value).toBe("compacted");
    expect(shouldSkipRedundantCompaction("thread-wd", 20_000)).toBe(true);

    markCompactionCompleted("other-scope", Date.now() - 30_000);
    expect(shouldSkipRedundantCompaction("other-scope", 20_000)).toBe(false);
  });
});
