/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isToolReadonly } from "../../../node/tools/common/toolSafety";
import appFsTools from "../../../node/tools/fs";
import appAstTools from "../../../node/tools/ast";

type ToolExec = (
  id: string,
  params: Record<string, unknown>,
  signal?: AbortSignal,
  onUpdate?: (u: unknown) => void,
) => Promise<{ content: Array<{ type: string; text: string }>; details: Record<string, unknown> }>;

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

describe("Wave A: Safety, Filesystem, Archives, and AST tools", () => {
  const dirs: string[] = [];

  function makeTmpDir(): string {
    const dir = mkdtempSync(join(tmpdir(), "app-wavea-"));
    dirs.push(dir);
    return dir;
  }

  afterEach(() => {
    while (dirs.length > 0) {
      const d = dirs.pop()!;
      rmSync(d, { recursive: true, force: true });
    }
  });

  it("classifies Wave A-D tools explicitly in toolSafety", () => {
    expect(isToolReadonly("fsStat")).toBe(true);
    expect(isToolReadonly("fsTree")).toBe(true);
    expect(isToolReadonly("docRead")).toBe(true);
    expect(isToolReadonly("astOutline")).toBe(true);
    expect(isToolReadonly("astRenamePreview")).toBe(true);

    expect(isToolReadonly("fsCopy")).toBe(false);
    expect(isToolReadonly("fsTrash")).toBe(false);
    expect(isToolReadonly("astRename")).toBe(false);
    expect(isToolReadonly("ptySpawn")).toBe(false);
    expect(isToolReadonly("verifyGate")).toBe(false);
  });

  it("executes all 11 filesystem & ZIP archive tools against disk", async () => {
    const root = makeTmpDir();
    mkdirSync(join(root, "src"), { recursive: true });
    writeFileSync(join(root, "src", "alpha.txt"), "hello\nworld\n", "utf8");
    writeFileSync(join(root, "src", "beta.txt"), "hello\nchanged\n", "utf8");

    const tools = collectTools(appFsTools({ cwd: root }));
    expect([...tools.keys()].sort()).toEqual([
      "compareFiles",
      "dirCreate",
      "docRead",
      "fsCopy",
      "fsDiff",
      "fsHash",
      "fsMove",
      "fsRenameBatch",
      "fsReplaceInFiles",
      "fsStat",
      "fsTrash",
      "fsTree",
      "read",
      "readBatch",
      "viewImage",
      "zipCreate",
      "zipExtract",
    ]);

    const statRes = await tools.get("fsStat")!.execute("1", { path: "src/alpha.txt" });
    expect(statRes.details.ok).toBe(true);
    expect(statRes.details.kind).toBe("file");

    const treeRes = await tools.get("fsTree")!.execute("2", { maxDepth: 2 });
    expect(treeRes.content[0]!.text).toContain("alpha.txt");

    const hashRes = await tools.get("fsHash")!.execute("3", { path: "src/alpha.txt", algorithm: "sha256" });
    expect(hashRes.details.digest).toMatch(/^[0-9a-f]{64}$/);

    const diffRes = await tools.get("fsDiff")!.execute("4", {
      path: "src/alpha.txt",
      compareWithPath: "src/beta.txt",
    });
    expect(diffRes.content[0]!.text).toContain("-world");
    expect(diffRes.content[0]!.text).toContain("+changed");

    await tools.get("fsCopy")!.execute("5", { source: "src/alpha.txt", destination: "copy.txt" });
    expect(readFileSync(join(root, "copy.txt"), "utf8")).toBe("hello\nworld\n");

    await tools.get("fsMove")!.execute("6", { source: "copy.txt", destination: "moved.txt" });
    expect(existsSync(join(root, "moved.txt"))).toBe(true);

    const renameRes = await tools.get("fsRenameBatch")!.execute("7", {
      directory: "src",
      pattern: "^beta\\.txt$",
      replacement: "gamma.txt",
      dryRun: false,
    });
    expect(renameRes.details.count).toBe(1);
    expect(existsSync(join(root, "src", "gamma.txt"))).toBe(true);

    await tools.get("zipCreate")!.execute("8", { sources: ["src"], outputPath: "bundle.zip" });
    await tools.get("zipExtract")!.execute("9", { archivePath: "bundle.zip", destinationDir: "unpacked" });
    expect(readFileSync(join(root, "unpacked", "src", "alpha.txt"), "utf8")).toBe("hello\nworld\n");

    const trashRes = await tools.get("fsTrash")!.execute("10", { path: "moved.txt" });
    expect(trashRes.details.ok).toBe(true);
    expect(existsSync(join(root, "moved.txt"))).toBe(false);
  });

  it("executes all 11 TypeScript AST navigation, typecheck, rename & deadCode tools", async () => {
    const root = makeTmpDir();
    writeFileSync(
      join(root, "tsconfig.json"),
      JSON.stringify({ compilerOptions: { target: "ES2022", module: "ESNext", strict: true } }),
      "utf8",
    );
    writeFileSync(
      join(root, "math.ts"),
      [
        "import { formatTag } from './helper';",
        "export function addNums(a: number, b: number): number {",
        "  return a + b;",
        "}",
        "export function unusedHelper(): string {",
        "  return formatTag('ok');",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );
    writeFileSync(
      join(root, "helper.ts"),
      "export function formatTag(v: string): string { return `[${v}]`; }\n",
      "utf8",
    );
    writeFileSync(
      join(root, "main.ts"),
      [
        "import { addNums } from './math';",
        "export function runSum(): number {",
        "  return addNums(2, 3);",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );

    const tools = collectTools(appAstTools({ cwd: root }));
    expect([...tools.keys()].sort()).toEqual([
      "astCalls",
      "astDeadCode",
      "astDef",
      "astFnBody",
      "astImports",
      "astInsertAfterSymbol",
      "astInsertBeforeSymbol",
      "astOutline",
      "astRefs",
      "astRename",
      "astRenamePreview",
      "astReplaceSymbolBody",
      "astTypecheck",
      "codeFormat",
      "lspDefinition",
      "lspDiagnostics",
      "lspReferences",
      "lspRename",
      "workspaceSymbols",
    ]);

    const outline = await tools.get("astOutline")!.execute("1", { file: "math.ts" });
    expect(outline.content[0]!.text).toContain("addNums");

    const defRes = await tools.get("astDef")!.execute("2", { file: "main.ts", line: 3, column: 10 });
    expect(defRes.content[0]!.text).toContain("math.ts");

    const refsRes = await tools.get("astRefs")!.execute("3", { file: "math.ts", line: 2, column: 17 });
    expect(refsRes.content[0]!.text).toContain("main.ts:3");

    const callsRes = await tools.get("astCalls")!.execute("4", { file: "math.ts", line: 2, column: 17 });
    expect(callsRes.content[0]!.text).toContain("runSum");

    const bodyRes = await tools.get("astFnBody")!.execute("5", { file: "math.ts", symbol: "addNums" });
    expect(bodyRes.content[0]!.text).toContain("return a + b;");

    const deadRes = await tools.get("astDeadCode")!.execute("6", { file: "math.ts" });
    expect(deadRes.content[0]!.text).toContain("unusedHelper");

    const tcRes = await tools.get("astTypecheck")!.execute("7", {});
    expect(tcRes.details.ok).toBe(true);

    const previewRes = await tools.get("astRenamePreview")!.execute("8", {
      file: "math.ts",
      line: 2,
      column: 17,
      newName: "sumNumbers",
    });
    expect(Number(previewRes.details.count)).toBeGreaterThanOrEqual(3);

    const renameRes = await tools.get("astRename")!.execute("9", {
      file: "math.ts",
      line: 2,
      column: 17,
      newName: "sumNumbers",
    });
    expect(renameRes.details.ok).toBe(true);
    expect(readFileSync(join(root, "main.ts"), "utf8")).toContain("sumNumbers(2, 3)");

    const importsRes = await tools.get("astImports")!.execute("10", { file: "math.ts" });
    expect(importsRes.details.ok).toBe(true);

    const formatRes = await tools.get("codeFormat")!.execute("11", { file: "main.ts" });
    expect(formatRes.details.ok).toBe(true);
  }, 20_000);
});
