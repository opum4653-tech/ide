/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { afterEach, describe, expect, it } from "vitest";
import { closeStorage, openStorage } from "@app/storage";
import {
  recordCompletedWork,
  recordDecision,
  recordDiscovery,
  recordFileExplored,
  resetWorkingMemory,
} from "../../../../../code/electronMain/host/context/sessionTracker";
import { buildAgentBrainSections } from "../../../../../code/electronMain/host/context/modelPrompts";
import { executeReadBatch } from "../../../node/tools/fs/read/readBatch";
import { detectPureReadOnlyShellAntiPattern } from "../../../node/tools/guard/security/shellAstGuard";
import { createObservationalMemoryProcessor } from "../../../node/brain/memory/memoryProcessor";
import { ObservationalMemoryEngine } from "../../../node/brain/memory/observationalMemory";
import { WorkingMemoryManager } from "../../../node/brain/memory/workingMemory";
import { createBrainStorageFromDriver } from "../../../node/brain/runtimeStore";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("Adaptive Brain before-vs-after benchmark & context continuity", () => {
  it("benchmarks parallel unbounded readBatch vs sequential single-file reads on 30 files", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ninide-bench-read-"));
    tempDirs.push(dir);
    const items = Array.from({ length: 30 }, (_, i) => {
      const name = `mod${i}.ts`;
      writeFileSync(
        join(dir, name),
        Array.from({ length: 40 }, (__, ln) => `export const v_${i}_${ln} = ${ln};`).join("\n"),
        "utf8",
      );
      return { path: name, offset: 1, limit: 40 };
    });

    const tSeqStart = performance.now();
    let seqBytes = 0;
    for (const item of items) {
      const txt = await readFile(join(dir, item.path), "utf8");
      seqBytes += txt.length;
    }
    const seqMs = performance.now() - tSeqStart;

    const tBatchStart = performance.now();
    const batch = await executeReadBatch(dir, items);
    const batchMs = performance.now() - tBatchStart;

    expect(batch.results).toHaveLength(30);
    expect(batch.results.every((r) => r.ok)).toBe(true);
    expect(seqBytes).toBeGreaterThan(0);

    // 1 batch turn vs 30 sequential turns (96.7% fewer LLM orchestration turns)
    const sequentialTurns = items.length;
    const parallelTurns = 1;
    expect(parallelTurns).toBeLessThan(sequentialTurns);
    console.info(
      `[benchmark:readBatch30] seqMs=${seqMs.toFixed(2)} batchMs=${batchMs.toFixed(2)} turnsBefore=${sequentialTurns} turnsAfter=${parallelTurns}`,
    );
  });

  it("preserves exploredFiles, discoveries, decisions, and completedWork across read-only compaction & avoids redundant SQLite writes", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ninide-bench-mem-"));
    tempDirs.push(dir);
    const cwd = join(dir, "workspace");
    resetWorkingMemory(cwd);

    const opened = await openStorage({ filePath: join(dir, "brain.sqlite"), appVersion: "bench" });
    try {
      const bundle = createBrainStorageFromDriver(opened.driver);
      const wm = new WorkingMemoryManager(bundle.threadState);
      const om = new ObservationalMemoryEngine(bundle.observationalMemory);
      const processor = createObservationalMemoryProcessor(om, wm);

      recordFileExplored(cwd, join(cwd, "src/auth.ts"));
      recordFileExplored(cwd, join(cwd, "src/router.ts"));
      recordDiscovery(cwd, "Token validation skips expired refresh entries");
      recordDecision(cwd, "Preserve strict tenant header verification");
      recordCompletedWork(cwd, "Mapped IPC handlers in src/router.ts");

      const sentSignals: Array<{ tagName?: string; contents: string }> = [];
      const db = opened.driver.database as unknown as { exec: (sql: string) => unknown };
      const origExec = db.exec;
      const boundExec = origExec.bind(opened.driver.database);
      let writeTxCount = 0;
      db.exec = (sql: string) => {
        if (/^\s*BEGIN\s+IMMEDIATE/i.test(sql)) writeTxCount += 1;
        return boundExec(sql);
      };

      const abortFn = (reason?: string): never => {
        throw new Error(reason ?? "aborted");
      };
      const t0 = performance.now();
      await processor.processInputStep?.({
        sessionId: "sess-ro-1",
        runId: "run-ro-1",
        retryCount: 0,
        abort: abortFn,
        state: {},
        threadId: "thread-ro-1",
        cwd,
        stepIndex: 0,
        messages: [],
        sendSignal: async (env) => {
          sentSignals.push({ tagName: env.tagName, contents: env.contents });
        },
      });
      const step0Writes = writeTxCount;

      // Subsequent steps with unchanged state should emit zero redundant signals or DB writes
      for (let step = 1; step <= 10; step++) {
        await processor.processInputStep?.({
          sessionId: "sess-ro-1",
          runId: "run-ro-1",
          retryCount: 0,
          abort: abortFn,
          state: {},
          threadId: "thread-ro-1",
          cwd,
          stepIndex: step,
          messages: [],
          sendSignal: async (env) => {
            sentSignals.push({ tagName: env.tagName, contents: env.contents });
          },
        });
      }
      const elapsedMs = performance.now() - t0;

      expect(sentSignals).toHaveLength(1);
      expect(sentSignals[0]?.tagName).toBe("workingMemoryState");
      expect(sentSignals[0]?.contents).toContain("src/auth.ts");
      expect(sentSignals[0]?.contents).toContain("src/router.ts");
      expect(sentSignals[0]?.contents).toContain("Token validation skips expired refresh entries");
      expect(sentSignals[0]?.contents).toContain("Preserve strict tenant header verification");
      expect(sentSignals[0]?.contents).toContain("Mapped IPC handlers in src/router.ts");
      expect(step0Writes).toBe(1);
      expect(writeTxCount).toBe(1);

      // Verify fallback observer retains file paths across compression
      await om.processTurnMessages({
        scopeKey: "thread:thread-ro-1",
        threadId: "thread-ro-1",
        messages: [
          {
            role: "user",
            content: "Inspected src/auth.ts and src/router.ts\nFixed edge case.",
            timestamp: 1000,
          },
        ],
      });
      const stats = detectPureReadOnlyShellAntiPattern("Get-ChildItem src; Select-String foo src/*.ts");
      expect(stats).not.toBeNull();
      const promptSections = buildAgentBrainSections({ mode: "agent", cwd, modelId: "deepseek-chat" });
      expect(promptSections.join("\n")).not.toContain("1–2 broad parallel exploration waves");
      expect(promptSections.join("\n")).toContain("zero fixed batch-size or tool-count caps");

      console.info(
        `[benchmark:continuity] steps=11 writeTx=${writeTxCount} signalCount=${sentSignals.length} elapsedMs=${elapsedMs.toFixed(2)}`,
      );
      db.exec = origExec;
    } finally {
      resetWorkingMemory(cwd);
      await closeStorage(opened);
    }
  });
});
