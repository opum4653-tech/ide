/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { closeStorage, openStorage, RewindBlobStore } from "@app/storage";
import { afterEach, describe, expect, it } from "vitest";
import { createDefaultAgentHostState } from "../../../../../../../packages/agents/main/src/core/defaultState";
import {
  acceptFileSnapshots,
  captureFileSnapshot,
  clearSessionFileDecisions,
  listFileDecisions,
  listFileSnapshots,
  restoreSingleFileSnapshot,
  setRewindBlobStoreForTests,
} from "../rewindSnapshot";

const tempDirs: string[] = [];

afterEach(() => {
  setRewindBlobStoreForTests(null);
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("rewindSnapshot per-file Keep / Undo", () => {
  it("restores modified existing files and removes newly created files on per-file undo", async () => {
    const workspace = mkdtempSync(join(tmpdir(), "app-rewind-test-"));
    tempDirs.push(workspace);
    const existingFile = join(workspace, "src", "app.ts");
    const newFile = join(workspace, "src", "added.ts");
    mkdirSync(join(workspace, "src"), { recursive: true });
    writeFileSync(existingFile, "export const v = 1;\n", "utf8");

    const state = createDefaultAgentHostState();
    state.cwd = workspace;
    const sessionId = `sess-${Date.now()}`;

    await captureFileSnapshot(state, sessionId, "tc-1", "edit", { path: "src/app.ts" });
    writeFileSync(existingFile, "export const v = 2;\n", "utf8");

    await captureFileSnapshot(state, sessionId, "tc-2", "write", { path: "src/added.ts" });
    writeFileSync(newFile, "export const added = true;\n", "utf8");

    const undoExisting = await restoreSingleFileSnapshot(state, sessionId, "src/app.ts");
    expect(undoExisting).toEqual({ ok: true, restored: true, deleted: false, path: existingFile });
    expect(readFileSync(existingFile, "utf8")).toBe("export const v = 1;\n");

    const undoCreated = await restoreSingleFileSnapshot(state, sessionId, "src/added.ts");
    expect(undoCreated).toEqual({ ok: true, restored: true, deleted: true, path: newFile });
    expect(existsSync(newFile)).toBe(false);

    expect(await listFileSnapshots(sessionId)).toHaveLength(0);
  });

  it("clears snapshot entries when accepted via Keep", async () => {
    const workspace = mkdtempSync(join(tmpdir(), "app-keep-test-"));
    tempDirs.push(workspace);
    const targetFile = join(workspace, "index.ts");
    writeFileSync(targetFile, "const a = 1;\n", "utf8");

    const state = createDefaultAgentHostState();
    state.cwd = workspace;
    const sessionId = `sess-keep-${Date.now()}`;

    await captureFileSnapshot(state, sessionId, "tc-3", "edit", { path: "index.ts" });
    writeFileSync(targetFile, "const a = 2;\n", "utf8");

    const kept = await acceptFileSnapshots(state, sessionId, "index.ts");
    expect(kept.ok).toBe(true);
    expect(kept.cleared).toBeGreaterThanOrEqual(1);
    expect(await listFileSnapshots(sessionId)).toHaveLength(0);
    expect(readFileSync(targetFile, "utf8")).toBe("const a = 2;\n");
  });

  it("captures background session snapshots using resolveSession cwd and extended mutation tools", async () => {
    const bgWorkspace = mkdtempSync(join(tmpdir(), "app-bg-rewind-"));
    const focusedWorkspace = mkdtempSync(join(tmpdir(), "app-focused-rewind-"));
    tempDirs.push(bgWorkspace, focusedWorkspace);

    const renameFile = join(bgWorkspace, "sym.ts");
    writeFileSync(renameFile, "export const oldSym = 1;\n", "utf8");

    const state = createDefaultAgentHostState();
    state.cwd = focusedWorkspace;
    const bgSessionId = `sess-bg-${Date.now()}`;
    state.resolveSession = (id?: string) =>
      id === bgSessionId
        ? ({ sessionId: bgSessionId, cwd: bgWorkspace, sessionManager: { getEntries: () => [] } } as never)
        : null;

    await captureFileSnapshot(state, bgSessionId, "tc-bg-ast", "astRename", { file: "sym.ts" });
    writeFileSync(renameFile, "export const newSym = 1;\n", "utf8");

    const restored = await restoreSingleFileSnapshot(state, bgSessionId, "sym.ts");
    expect(restored).toEqual({ ok: true, restored: true, deleted: false, path: renameFile });
    expect(readFileSync(renameFile, "utf8")).toBe("export const oldSym = 1;\n");
  });

  it("persists keep/undo decisions across queries, keeps Turn 1 on Turn 2 undo, and handles extended tool names", async () => {
    const workspace = mkdtempSync(join(tmpdir(), "app-decisions-test-"));
    const otherWorkspace = mkdtempSync(join(tmpdir(), "app-other-cwd-"));
    tempDirs.push(workspace, otherWorkspace);

    const targetFile = join(workspace, "src", "feature.ts");
    const extraFile = join(workspace, "src", "helper.ts");
    mkdirSync(join(workspace, "src"), { recursive: true });
    writeFileSync(targetFile, "v0\n", "utf8");

    const state = createDefaultAgentHostState();
    state.cwd = otherWorkspace;
    state.resolveSession = (id?: string) =>
      id === sessionId
        ? ({ sessionId, cwd: workspace, sessionManager: { getEntries: () => [] } } as never)
        : null;
    const sessionId = `sess-dec-${Date.now()}`;

    await captureFileSnapshot(state, sessionId, "tc-t1", "edit_file", { path: "src/feature.ts" });
    writeFileSync(targetFile, "v1\n", "utf8");

    await captureFileSnapshot(state, sessionId, "tc-helper", "write_file", { path: "src/helper.ts" });
    writeFileSync(extraFile, "helper\n", "utf8");

    // Keep only feature.ts explicitly (using relative path with explicit cwd)
    const keptOne = await acceptFileSnapshots(state, sessionId, "src/feature.ts", {
      cwd: workspace,
      toolCallIds: ["tc-t1"],
    });
    expect(keptOne).toEqual({ ok: true, cleared: 1 });

    // Edit feature.ts again in Turn 2 and multi_edit helper.ts
    await captureFileSnapshot(state, sessionId, "tc-t2", "multi_edit", {
      edits: [{ path: "src/feature.ts" }],
    });
    writeFileSync(targetFile, "v2\n", "utf8");

    // Undo Turn 2 of feature.ts -> must restore v1 (Kept Turn 1), NOT v0
    const undoTurn2 = await restoreSingleFileSnapshot(state, sessionId, "src/feature.ts", {
      cwd: workspace,
      toolCallIds: ["tc-t2"],
    });
    expect(undoTurn2).toMatchObject({ ok: true, restored: true, deleted: false });
    expect(readFileSync(targetFile, "utf8")).toBe("v1\n");

    const listed = await listFileDecisions(state, sessionId, workspace);
    expect(listed.decisions).toHaveLength(1);
    expect(listed.decisions[0]).toMatchObject({
      action: "undo",
      toolCallIds: ["tc-t1", "tc-t2"],
    });
    expect(listed.snapshotPaths).toEqual([extraFile]);

    // Keep all remaining pending files cleanly
    const keptAll = await acceptFileSnapshots(state, sessionId, undefined, {
      cwd: workspace,
      files: [{ filePath: "src/helper.ts", toolCallIds: ["tc-helper"] }],
    });
    expect(keptAll.ok).toBe(true);

    const listedAfterAll = await listFileDecisions(state, sessionId, workspace);
    expect(listedAfterAll.decisions).toHaveLength(2);
    expect(listedAfterAll.snapshotPaths).toHaveLength(0);

    await clearSessionFileDecisions(sessionId);
    const afterDelete = await listFileDecisions(state, sessionId, workspace);
    expect(afterDelete.decisions).toHaveLength(0);
  });

  it("deduplicates identical pre-edit file contents across turns in SQLite rewind_blobs", async () => {
    const workspace = mkdtempSync(join(tmpdir(), "app-rewind-sql-ws-"));
    const dbDir = mkdtempSync(join(tmpdir(), "app-rewind-sql-db-"));
    tempDirs.push(workspace, dbDir);
    const opened = await openStorage({ filePath: join(dbDir, "rewind.sqlite"), appVersion: "test" });
    const store = new RewindBlobStore(opened.driver);
    setRewindBlobStoreForTests(store);

    try {
      const target = join(workspace, "shared.ts");
      const identicalContent = "export const identicalPayload = 'same-bytes';\n";
      writeFileSync(target, identicalContent, "utf8");

      const state = createDefaultAgentHostState();
      state.cwd = workspace;

      await captureFileSnapshot(state, "sess-dedup", "tc-1", "edit", { path: "shared.ts" });
      // File content stays identical across a second capture in another session/turn -> only 1 SQLite blob row!
      await captureFileSnapshot(state, "sess-dedup-2", "tc-2", "edit", { path: "shared.ts" });

      expect(store.countDistinctBlobs()).toBe(1);
      expect(await listFileSnapshots("sess-dedup")).toHaveLength(1);
      expect(await listFileSnapshots("sess-dedup-2")).toHaveLength(1);

      await clearSessionFileDecisions("sess-dedup");
      await clearSessionFileDecisions("sess-dedup-2");
      expect(store.countDistinctBlobs()).toBe(0);
    } finally {
      setRewindBlobStoreForTests(null);
      await closeStorage(opened);
    }
  });
});
