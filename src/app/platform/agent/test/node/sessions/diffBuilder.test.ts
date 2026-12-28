/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildToolDiffContents,
  buildUnifiedDiffData,
  parseUnifiedPatchToHunks,
} from "../../../node/sessions/diffBuilder";

describe("diffBuilder", () => {
  it("parses unified patch headers, line numbers, added and removed counts", () => {
    const patch = [
      "--- src/index.ts",
      "+++ src/index.ts",
      "@@ -6,5 +6,8 @@",
      " import { contextBridge, ipcRenderer } from \"electron\";",
      "+import {",
      "+  CHANNEL_ALIASES,",
      "+  isAllowedInvokeChannel,",
      "+} from \"./channels\";",
      " ",
      "@@ -255,3 +258,3 @@",
      " const normalized = channelAliases[channel] ?? channel;",
      "-if (!allowed.has(normalized)) {",
      "+if (!isAllowedInvokeChannel(channel, allowed, channelAliases)) {",
      "   return null;",
    ].join("\n");

    const parsed = parseUnifiedPatchToHunks(patch);
    expect(parsed.added).toBe(5);
    expect(parsed.removed).toBe(1);
    expect(parsed.firstChangedLine).toBe(7);
    expect(parsed.hunks).toHaveLength(2);
    expect(parsed.hunks[1]?.lines?.find((l) => l.kind === "del")?.oldLine).toBe(256);
    expect(parsed.hunks[1]?.lines?.find((l) => l.kind === "add")?.newLine).toBe(259);
  });

  it("computes prefix/suffix trimmed LCS unified diffs quickly across multi-line edits", () => {
    const oldLines = Array.from({ length: 120 }, (_, i) => `const line${i + 1} = ${i + 1};`);
    const newLines = [...oldLines];
    newLines[44] = "const line45 = 999;";
    newLines.splice(46, 0, "const inserted = true;");

    const result = buildUnifiedDiffData("src/big.ts", oldLines.join("\n"), newLines.join("\n"), 2);
    expect(result.added).toBe(2);
    expect(result.removed).toBe(1);
    expect(result.firstChangedLine).toBe(45);
    expect(result.hunks).toHaveLength(1);
    expect(result.patch).toContain("@@ -43,");
  });

  it("extracts DiffContent for edit, multiEdit, write, and apply_patch tools", () => {
    const cwd = resolve("workspace");

    const editDiff = buildToolDiffContents({
      toolName: "edit",
      args: { path: "src/index.ts" },
      result: {
        details: {
          firstChangedLine: 2,
          patch: "--- src/index.ts\n+++ src/index.ts\n@@ -1,2 +1,2 @@\n-const a = 1;\n+const a = 2;\n const b = 3;\n",
        },
      },
      cwd,
    });
    expect(editDiff).toHaveLength(1);
    expect(editDiff[0]?.diff).toMatchObject({
      path: resolve(cwd, "src/index.ts"),
      added: 1,
      removed: 1,
      firstChangedLine: 2,
    });

    const multiDiff = buildToolDiffContents({
      toolName: "multiEdit",
      args: {},
      result: {
        details: {
          diffs: [
            { path: "a.ts", old: "const x = 1;\n", new: "const x = 2;\n", isNew: false },
            { path: "b.ts", old: "line1\n", new: "line1\nline2\n", isNew: false },
          ],
        },
      },
      cwd,
    });
    expect(multiDiff).toHaveLength(2);
    expect(multiDiff[0]?.diff).toMatchObject({ added: 1, removed: 1 });
    expect(multiDiff[1]?.diff).toMatchObject({ added: 1, removed: 0 });

    const newWrite = buildToolDiffContents({
      toolName: "write",
      args: { path: "created.ts", content: "export const ok = 1;\nexport const two = 2;\n" },
      result: {},
      cwd,
      beforeSnapshots: [{ path: resolve(cwd, "created.ts"), exists: false, content: null }],
    });
    expect(newWrite).toHaveLength(1);
    expect(newWrite[0]?.diff).toMatchObject({
      path: resolve(cwd, "created.ts"),
      added: 2,
      removed: 0,
      isNew: true,
    });

    const overwriteWrite = buildToolDiffContents({
      toolName: "write",
      args: { path: "existing.ts", content: "one\ntwo-updated\nthree\n" },
      result: {},
      cwd,
      beforeSnapshots: [{ path: resolve(cwd, "existing.ts"), exists: true, content: "one\ntwo\nthree\n" }],
    });
    expect(overwriteWrite[0]?.diff).toMatchObject({
      added: 1,
      removed: 1,
      isNew: false,
    });
  });
});
