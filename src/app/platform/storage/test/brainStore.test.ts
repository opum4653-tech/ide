/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { BrainOpsStore } from "../node/sqlite/brainOpsStore";
import { diffState } from "../node/sqlite/brainStatePatch";
import { CodebaseIndexStore } from "../node/sqlite/codebaseStore";
import { KnowledgeGraphStore } from "../node/sqlite/knowledgeGraphStore";
import { closeStorage, openStorage, type OpenStorageResult } from "../node/sqlite/openStorage";
import { ObservationalMemoryStore } from "../node/sqlite/observationalMemoryStore";
import { RewindBlobStore } from "../node/sqlite/rewindBlobStore";
import { SignalQueueStore } from "../node/sqlite/signalQueueStore";
import { ThreadStateRevisionError, ThreadStateStore } from "../node/sqlite/threadStateStore";
import { WorkflowJournalStore, WorkflowRunFenceError } from "../node/sqlite/workflowJournalStore";

const tempDirs: string[] = [];

async function makeDb(): Promise<OpenStorageResult> {
  const dir = mkdtempSync(join(tmpdir(), "app-brain-store-"));
  tempDirs.push(dir);
  return openStorage({ filePath: join(dir, "brain.sqlite"), appVersion: "test" });
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("Phase 0 Brain SQLite Stores (Migrations v13-v14)", () => {
  it("applies v13-v14 cleanly and passes SQLite integrity check", async () => {
    const opened = await makeDb();
    try {
      expect(opened.migration.finalVersion).toBeGreaterThanOrEqual(16);
      expect(opened.driver.integrityCheckSync().ok).toBe(true);
    } finally {
      await closeStorage(opened);
    }
  });

  it("WorkflowJournalStore replays state-diff patches, preserves step order, and enforces generation fencing", async () => {
    const opened = await makeDb();
    try {
      const store = new WorkflowJournalStore(opened.driver);
      const initial = { iteration: 0, files: ["a.ts"], meta: { ok: true } };
      const header = await store.createOrUpdateRun({
        runId: "run-1",
        workflowName: "agentic-loop",
        threadId: "thread-1",
        status: "running",
        activeStepId: "step-a",
        initialState: initial,
      });
      expect(header.runGeneration).toBe(1);

      const nextState = { iteration: 1, files: ["a.ts", "b.ts"], meta: { ok: true, checked: true } };
      await store.appendEntries({
        runId: "run-1",
        expectedGeneration: 1,
        activeStepId: "step-b",
        entries: [
          { kind: "step", stepId: "step-a", result: { status: "running", count: 1 } },
          { kind: "step", stepId: "step-b", result: { status: "success", out: "done" } },
          { kind: "state-patch", ops: diffState(initial, nextState) },
        ],
      });
      // Rewrite step-a; firstSeq must keep step-a before step-b
      await store.appendEntries({
        runId: "run-1",
        expectedGeneration: 1,
        status: "suspended",
        entries: [{ kind: "step", stepId: "step-a", result: { status: "success", count: 2 } }],
      });

      const loaded = store.loadRun("run-1");
      expect(loaded).toBeDefined();
      expect(loaded!.status).toBe("suspended");
      expect(loaded!.state).toEqual(nextState);
      expect(Object.keys(loaded!.steps)).toEqual(["step-a", "step-b"]);
      expect(loaded!.steps["step-a"]).toEqual({ status: "success", count: 2 });

      const claimed = await store.claimNextGeneration("run-1");
      expect(claimed?.runGeneration).toBe(2);
      await expect(
        store.appendEntries({
          runId: "run-1",
          expectedGeneration: 1,
          entries: [{ kind: "step", stepId: "step-c", result: {} }],
        }),
      ).rejects.toBeInstanceOf(WorkflowRunFenceError);
    } finally {
      await closeStorage(opened);
    }
  });

  it("ObservationalMemoryStore enforces cycle dedup, safe partial swap, superseded redirect, and non-stranding reflection rollover", async () => {
    const opened = await makeDb();
    try {
      const store = new ObservationalMemoryStore(opened.driver);
      const scope = "thread:t1";
      const head0 = await store.getOrCreateHeadRecord({ scopeKey: scope, threadId: "t1" });

      const first = await store.appendBufferedChunk({
        scopeKey: scope,
        targetRecordId: head0.recordId,
        cycleId: "cycle-1",
        lastObservedAt: "2026-12-07T00:01:00.000Z",
        tokenCount: 500,
        content: "- User opened App repo",
      });
      expect(first.inserted).toBe(true);

      // Idempotent cycleId must not duplicate
      const dup = await store.appendBufferedChunk({
        scopeKey: scope,
        targetRecordId: head0.recordId,
        cycleId: "cycle-1",
        lastObservedAt: "2026-12-07T00:01:00.000Z",
        tokenCount: 500,
        content: "- User opened App repo",
      });
      expect(dup.inserted).toBe(false);

      const second = await store.appendBufferedChunk({
        scopeKey: scope,
        targetRecordId: head0.recordId,
        cycleId: "cycle-2",
        lastObservedAt: "2026-12-07T00:02:00.000Z",
        tokenCount: 600,
        content: "- Agent inspected storage migrations",
      });
      expect(second.record.bufferedChunks).toHaveLength(2);

      // Swap only the first chunk; second chunk must remain intact
      const chunk1Id = second.record.bufferedChunks[0]!.chunkId;
      const swapped = await store.swapBufferedToActive({
        scopeKey: scope,
        chunkIds: [chunk1Id],
        observedMessageIds: ["m1"],
      });
      expect(swapped.activatedCount).toBe(1);
      expect(swapped.record.activeObservations).toContain("User opened App repo");
      expect(swapped.record.bufferedChunks).toHaveLength(1);

      // Reflector rollover must carry remaining chunk-2 forward and preserve unreflected lines
      const reflected = await store.createReflectionGeneration({
        scopeKey: scope,
        reflectedText: "* Condensed: Repo opened",
        reflectedLineCount: 1,
      });
      expect(reflected.generationCount).toBe(1);
      expect(reflected.bufferedChunks).toHaveLength(1);
      expect(reflected.bufferedChunks[0]!.cycleId).toBe("cycle-2");

      // Slow Observer holding old head0.recordId must auto-redirect to reflected head
      const redirected = await store.appendBufferedChunk({
        scopeKey: scope,
        targetRecordId: head0.recordId,
        cycleId: "cycle-3",
        lastObservedAt: "2026-12-07T00:03:00.000Z",
        tokenCount: 300,
        content: "- Slow chunk arrived after reflection",
      });
      expect(redirected.inserted).toBe(true);
      expect(redirected.record.recordId).toBe(reflected.recordId);
      expect(redirected.record.bufferedChunks).toHaveLength(2);
    } finally {
      await closeStorage(opened);
    }
  });

  it("ThreadStateStore, SignalQueueStore, and BrainOpsStore enforce revision checks, transient cleanup, and task adoption", async () => {
    const opened = await makeDb();
    try {
      const threads = new ThreadStateStore(opened.driver);
      const s1 = await threads.setState("t1", "goal", { objective: "Build brain" });
      expect(s1.revision).toBe(1);
      await expect(threads.setState("t1", "goal", { objective: "Stale" }, 99)).rejects.toBeInstanceOf(
        ThreadStateRevisionError,
      );
      await threads.createBranch({ threadId: "t1-child", parentThreadId: "t1", forkEntryId: "e5", state: "pending" });
      expect(threads.listChildBranches("t1", true)).toHaveLength(0);
      await threads.markBranchReady("t1-child");
      expect(threads.listChildBranches("t1", true)).toHaveLength(1);

      const signals = new SignalQueueStore(opened.driver);
      const st1 = await signals.enqueue({ threadId: "t1", category: "state", cacheKey: "goal", payload: { v: 1 } });
      const st2 = await signals.enqueue({ threadId: "t1", category: "state", cacheKey: "goal", payload: { v: 1 } });
      expect(st1.deduped).toBe(false);
      expect(st2.deduped).toBe(true);
      await signals.enqueue({ threadId: "t1", category: "reactive", transient: true, payload: { note: "ping" } });

      const taken = await signals.takePendingForRun("t1", "run-a");
      expect(taken).toHaveLength(2);
      // Crash recovery: release returns signals to pending
      expect(await signals.releaseRun("run-a")).toBe(2);

      const retaken = await signals.takePendingForRun("t1", "run-b");
      expect(retaken).toHaveLength(2);
      const ack = await signals.acknowledgeRun("run-b");
      expect(ack).toEqual({ consumed: 1, deletedTransient: 1 });
      expect(signals.listSignals("t1")).toHaveLength(1);

      const ops = new BrainOpsStore(opened.driver);
      const t = await ops.createTask({ sessionId: "s1", threadId: "t1", kind: "build", title: "Run tests" });
      expect(ops.listActiveTasksForAdoption().map((x) => x.taskId)).toContain(t.taskId);
      await ops.updateTask(t.taskId, { status: "completed", result: { ok: true } });
      expect(ops.listActiveTasksForAdoption()).toHaveLength(0);
      await ops.recordScore({ scorerId: "goal-judge", sessionId: "s1", score: 1, passed: true, reason: "Verified" });
      expect(ops.listScores({ scorerId: "goal-judge" })).toHaveLength(1);
    } finally {
      await closeStorage(opened);
    }
  });

  it("CodebaseIndexStore, KnowledgeGraphStore, and RewindBlobStore persist multi-root search, provenance, and deduped blobs (v15-v16)", async () => {
    const opened = await makeDb();
    try {
      const codebase = new CodebaseIndexStore(opened.driver);
      await codebase.replaceFileIndex({
        rootKey: "root:app",
        relPath: "src/auth.ts",
        mtimeMs: 1234,
        sizeBytes: 256,
        sha256: "hash-auth",
        language: "typescript",
        symbols: [{ name: "verifyJwtToken", kind: "function", line: 12 }],
        chunks: [
          {
            chunkId: "root:app::src/auth.ts#0",
            startLine: 1,
            endLine: 30,
            symbolName: "verifyJwtToken",
            chunkKind: "function",
            content: "export function verifyJwtToken(token: string) { return decode(token); }",
            vector: [0.9, 0.1, 0],
          },
        ],
        edges: [
          {
            edgeId: "e1",
            fromFile: "src/auth.ts",
            fromSymbol: "verifyJwtToken",
            edgeKind: "api_route",
            toTarget: "POST /v1/auth/verify",
            line: 18,
          },
        ],
      });

      const hits = codebase.searchHybrid({
        rootKeys: ["root:app"],
        query: "verifyJwtToken",
        queryVector: [0.85, 0.15, 0],
      });
      expect(hits).toHaveLength(1);
      expect(hits[0]?.symbolName).toBe("verifyJwtToken");
      expect(codebase.findImpactEdges({ rootKeys: ["root:app"], targetPattern: "auth/verify" })).toHaveLength(1);

      const knowledge = new KnowledgeGraphStore(opened.driver);
      expect(() =>
        knowledge.upsertNode({
          scopeKey: "repo:app",
          slug: "bad-verified",
          title: "Missing Provenance",
          origin: "verified",
          body: "Should reject verified without sourceUrl",
        }),
      ).toThrow(/sourceUrl/i);

      const node = await knowledge.upsertNode({
        scopeKey: "repo:app",
        slug: "auth-contract",
        title: "JWT Auth Contract",
        origin: "verified",
        sourceUrl: "src/auth.ts#L12",
        body: "See [[session-store]] for cookie persistence.",
        vector: [0.5, 0.5, 0],
      });
      expect(knowledge.listEdgesFrom(node.nodeId)[0]?.toRef).toBe("session-store");
      expect(
        knowledge.searchSemanticVectors({ scopeKeys: ["repo:app"], queryVector: [0.5, 0.5, 0] }),
      ).toHaveLength(1);

      const blobs = new RewindBlobStore(opened.driver);
      const identicalContent = "export const version = 1;\n";
      await blobs.recordTurnSnapshot({
        sessionId: "s-rewind",
        promptId: "p-1",
        toolCallId: "tc-1",
        toolName: "edit",
        pathKey: "c:/repo/a.ts",
        filePath: "C:/repo/a.ts",
        exists: true,
        content: identicalContent,
      });
      await blobs.recordTurnSnapshot({
        sessionId: "s-rewind",
        promptId: "p-2",
        toolCallId: "tc-2",
        toolName: "edit",
        pathKey: "c:/repo/a.ts",
        filePath: "C:/repo/a.ts",
        exists: true,
        content: identicalContent,
      });
      expect(blobs.countDistinctBlobs()).toBe(1);
      await blobs.deletePromptEntries("s-rewind", ["p-1", "p-2"]);
      expect(blobs.countDistinctBlobs()).toBe(0);
    } finally {
      await closeStorage(opened);
    }
  });
});
