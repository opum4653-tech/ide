/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createDefaultAgentHostState } from "./defaultState";
import {
  acceptFileSnapshots,
  captureFileSnapshot,
  listFileSnapshots,
  restoreSingleFileSnapshot,
} from "./rewindSnapshot";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("rewindSnapshot per-file Keep / Undo", () => {
  it("restores modified existing files and removes newly created files on per-file undo", async () => {
    const workspace = mkdtempSync(join(tmpdir(), "ninide-rewind-test-"));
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
    expect(undoExisting).toEqual({ ok: true, restored: true, deleted: false });
    expect(readFileSync(existingFile, "utf8")).toBe("export const v = 1;\n");

    const undoCreated = await restoreSingleFileSnapshot(state, sessionId, "src/added.ts");
    expect(undoCreated).toEqual({ ok: true, restored: true, deleted: true });
    expect(existsSync(newFile)).toBe(false);

    expect(await listFileSnapshots(sessionId)).toHaveLength(0);
  });

  it("clears snapshot entries when accepted via Keep", async () => {
    const workspace = mkdtempSync(join(tmpdir(), "ninide-keep-test-"));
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
});
