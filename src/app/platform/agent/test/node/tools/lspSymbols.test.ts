/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import appAstTools from "../../../node/tools/ast";
import {
  applyLspTextEdits,
  extractWorkspaceEditFiles,
  resolveWorkspaceEditTargets,
} from "../../../node/tools/ast/lsp/lspSymbols";
import { isToolReadonly } from "../../../node/tools/common/toolSafety";

type ToolExec = (
  id: string,
  params: Record<string, unknown>,
  signal?: AbortSignal,
  onUpdate?: (u: unknown) => void,
) => Promise<{
  content: Array<{ type: string; text: string }>;
  details: Record<string, unknown>;
  isError?: boolean;
}>;

function collectTools(factory: (ninsorAgent: ExtensionAPI) => void): Map<string, { execute: ToolExec }> {
  const tools = new Map<string, { execute: ToolExec }>();
  const fakePi = {
    registerTool: (def: { name: string; execute: ToolExec }) => {
      tools.set(def.name, def);
    },
  } as unknown as ExtensionAPI;
  factory(fakePi);
  return tools;
}

describe("LSP symbol tools", () => {
  const dirs: string[] = [];

  afterEach(() => {
    while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true });
  });

  it("classifies safety levels and registers the tools in the AST pack", () => {
    expect(isToolReadonly("lspDefinition")).toBe(true);
    expect(isToolReadonly("lspReferences")).toBe(true);
    expect(isToolReadonly("lspRename")).toBe(false);

    const root = mkdtempSync(join(tmpdir(), "app-lspsym-"));
    dirs.push(root);
    const tools = collectTools(appAstTools({ cwd: root }));
    expect(tools.has("lspDefinition")).toBe(true);
    expect(tools.has("lspReferences")).toBe(true);
    expect(tools.has("lspRename")).toBe(true);
  });

  it("applies LSP text edits against CRLF content without shifting offsets", () => {
    const content = "const alpha = 1;\r\nconst beta = 2;\r\n";
    const updated = applyLspTextEdits(content, [
      {
        range: { start: { line: 1, character: 6 }, end: { line: 1, character: 10 } },
        newText: "gamma",
      },
      {
        range: { start: { line: 0, character: 6 }, end: { line: 0, character: 11 } },
        newText: "delta",
      },
    ]);
    expect(updated).toBe("const delta = 1;\r\nconst gamma = 2;\r\n");
  });

  it("extracts workspace edits from changes and documentChanges", () => {
    const edits = [
      {
        range: { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } },
        newText: "let",
      },
    ];
    const fromChanges = extractWorkspaceEditFiles({ changes: { "file:///a.ts": edits } });
    expect(fromChanges).toEqual([{ uri: "file:///a.ts", edits }]);

    const fromDocChanges = extractWorkspaceEditFiles({
      documentChanges: [{ textDocument: { uri: "file:///b.ts" }, edits }],
    });
    expect(fromDocChanges).toEqual([{ uri: "file:///b.ts", edits }]);
  });

  it("confines rename targets to the active workspace", () => {
    const root = mkdtempSync(join(tmpdir(), "app-lspsym-root-"));
    const outside = mkdtempSync(join(tmpdir(), "app-lspsym-out-"));
    dirs.push(root, outside);
    const insideFile = join(root, "inside.ts");
    const outsideFile = join(outside, "outside.ts");
    const edit = {
      changes: {
        [pathToFileURL(insideFile).href]: [
          {
            range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
            newText: "x",
          },
        ],
      },
    };
    const targets = resolveWorkspaceEditTargets(root, edit);
    expect(targets).toHaveLength(1);
    expect(targets[0]!.absFile).toBe(insideFile);

    const escaped = {
      changes: {
        [pathToFileURL(outsideFile).href]: [
          {
            range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
            newText: "x",
          },
        ],
      },
    };
    expect(() => resolveWorkspaceEditTargets(root, escaped)).toThrow("Path escapes workspace root");
  });

  it("returns clear errors for unsupported files, bad positions, and invalid rename names", async () => {
    const root = mkdtempSync(join(tmpdir(), "app-lspsym-err-"));
    dirs.push(root);
    writeFileSync(join(root, "notes.txt"), "hello\n", "utf8");
    const tools = collectTools(appAstTools({ cwd: root }));

    const unsupported = await tools.get("lspDefinition")!.execute("1", {
      file: "notes.txt",
      line: 1,
      column: 1,
    });
    expect(unsupported.isError).toBe(true);
    expect(unsupported.content[0]!.text).toContain("No language server mapping exists");

    const badPosition = await tools.get("lspReferences")!.execute("2", {
      file: "notes.txt",
      line: 0,
      column: 1,
    });
    expect(badPosition.isError).toBe(true);
    expect(badPosition.content[0]!.text).toContain("'line' must be a 1-based integer");

    const escaped = await tools.get("lspDefinition")!.execute("3", {
      file: "../outside.py",
      line: 1,
      column: 1,
    });
    expect(escaped.isError).toBe(true);
    expect(escaped.content[0]!.text).toContain("Path escapes workspace root");

    const badName = await tools.get("lspRename")!.execute("4", {
      file: "notes.txt",
      line: 1,
      column: 1,
      newName: "bad name",
    });
    expect(badName.isError).toBe(true);
    expect(badName.content[0]!.text).toContain("'newName' must be a non-empty name");
  });
});
