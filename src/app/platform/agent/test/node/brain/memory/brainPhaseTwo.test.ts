/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { closeStorage, openStorage, type OpenStorageResult } from "@app/storage";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createBrainStorageFromDriver } from "../../../../node/brain/runtimeStore";
import { ObservationalMemoryEngine } from "../../../../node/brain/memory/observationalMemory";
import { ThreadBranchManager } from "../../../../node/brain/memory/threadBranching";
import { WorkingMemoryManager } from "../../../../node/brain/memory/workingMemory";

const tempDirs: string[] = [];

async function makeTempStorage(): Promise<OpenStorageResult> {
  const dir = mkdtempSync(join(tmpdir(), "app-brain-p2-"));
  tempDirs.push(dir);
  return openStorage({ filePath: join(dir, "brain.sqlite"), appVersion: "test" });
}

function makeMessages(count: number, charsEach = 400): AgentMessage[] {
  const base = Date.parse("2026-12-07T01:00:00.000Z");
  return Array.from({ length: count }, (_, idx) => ({
    role: "user" as const,
    content: `Turn ${idx}: ` + "x".repeat(charsEach),
    timestamp: base + idx * 10_000,
  }));
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("Phase 2 Observational Memory, Working Memory & Thread Branching", () => {
  it("buffers asynchronously, activates chunks on threshold, projects compressed context, and reflects", async () => {
    const opened = await makeTempStorage();
    try {
      const bundle = createBrainStorageFromDriver(opened.driver);
      const modelInvoker = vi.fn(async ({ systemPrompt }) => {
        if (systemPrompt.includes("reflector")) {
          return "<observations>\n* Reflected summary of earlier coding turns\n</observations>";
        }
        return "<observations>\n* (01:00) User asked to implement durable brain\n* (01:01) Verified migration tests\n</observations>";
      });

      const progressEvents: number[] = [];
      const om = new ObservationalMemoryEngine(bundle.observationalMemory, {
        bufferTokens: 200,
        messageTokens: 700,
        observationTokens: 20,
        retentionTailMessages: 2,
        modelInvoker,
        onProgress: (p) => progressEvents.push(p.generationCount),
      });

      // 4 messages * ~100 tokens = ~400 tokens -> triggers async buffer (>=200, <700)
      const batch1 = makeMessages(4, 380);
      await om.processTurnMessages({ scopeKey: "thread:t1", threadId: "t1", messages: batch1 });
      await om.waitForBuffering("thread:t1");

      const midHead = bundle.observationalMemory.getHeadRecord("thread:t1");
      expect(midHead?.bufferedChunks.length).toBe(1);

      // 8 messages -> ~800 tokens (>=700) -> activates buffered chunk, observes remaining tail, runs reflection (>=20)
      const batch2 = makeMessages(8, 380);
      const afterHead = await om.processTurnMessages({
        scopeKey: "thread:t1",
        threadId: "t1",
        messages: batch2,
      });
      expect(afterHead.generationCount).toBe(1);
      expect(afterHead.activeObservations).toContain("Reflected summary");
      expect(progressEvents.length).toBeGreaterThan(0);

      // Context projection drops observed messages and retains tail + <observationalMemory>
      const projected = om.projectContextMessages("thread:t1", batch2);
      expect(projected.length).toBeLessThan(batch2.length + 1);
      expect(String((projected[0] as { content: unknown }).content)).toContain('<observationalMemory generation="1"');
    } finally {
      await closeStorage(opened);
    }
  });

  it("persists working memory and clones OM + working memory when branching a thread", async () => {
    const opened = await makeTempStorage();
    try {
      const bundle = createBrainStorageFromDriver(opened.driver);
      const wm = new WorkingMemoryManager(bundle.threadState);
      await wm.update("t-main", {
        projectOverview: "App Desktop Electron",
        activeFocus: "Brain orchestration",
        editedFiles: ["brain.ts"],
        appendNote: "Uses SQLite WAL",
      });

      await bundle.observationalMemory.getOrCreateHeadRecord({ scopeKey: "thread:t-main", threadId: "t-main" });
      await bundle.observationalMemory.appendSyncObservation({
        scopeKey: "thread:t-main",
        observationsText: "* Parent observed fact",
        lastObservedAt: "2026-12-07T02:00:00.000Z",
      });

      const branches = new ThreadBranchManager(bundle.threadState, bundle.observationalMemory);
      const branch = await branches.forkThread({
        parentThreadId: "t-main",
        childThreadId: "t-fork",
        forkEntryId: "entry-42",
      });
      expect(branch.state).toBe("ready");
      expect(branches.listBranches("t-main")).toHaveLength(1);

      const childWm = wm.get("t-fork");
      expect(childWm.projectOverview).toBe("App Desktop Electron");
      expect(childWm.notes).toEqual(["Uses SQLite WAL"]);

      const childOm = bundle.observationalMemory.getHeadRecord("thread:t-fork");
      expect(childOm?.activeObservations).toContain("Parent observed fact");
    } finally {
      await closeStorage(opened);
    }
  });
});
