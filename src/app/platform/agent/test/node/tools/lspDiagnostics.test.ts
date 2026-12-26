/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import appAstTools from "../../../node/tools/ast";
import { isToolReadonly } from "../../../node/tools/common/toolSafety";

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

describe("lspDiagnostics tool", () => {
  const dirs: string[] = [];

  afterEach(() => {
    while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true });
  });

  it("is classified as a read-only tool", () => {
    expect(isToolReadonly("lspDiagnostics")).toBe(true);
  });

  it("reports the real TypeScript error of one file", async () => {
    const root = mkdtempSync(join(tmpdir(), "app-lsp-"));
    dirs.push(root);
    writeFileSync(
      join(root, "broken.ts"),
      "export const brokenValue: number = 'oops';\nexport function ok(): number { return 1; }\n",
      "utf8",
    );
    const tools = collectTools(appAstTools({ cwd: root }));
    const result = await tools.get("lspDiagnostics")!.execute("1", { file: "broken.ts", limit: 10 });
    expect(result.details.ok).toBe(false);
    expect((result.details.errors as number) > 0).toBe(true);
    expect(result.content[0]!.text).toContain("broken.ts");
    expect(result.content[0]!.text).toContain("error");
  });

  it("reports a clean file as zero problems", async () => {
    const root = mkdtempSync(join(tmpdir(), "app-lsp-"));
    dirs.push(root);
    writeFileSync(join(root, "clean.ts"), "export const answer: number = 42;\n", "utf8");
    const tools = collectTools(appAstTools({ cwd: root }));
    const result = await tools.get("lspDiagnostics")!.execute("1", { file: "clean.ts" });
    expect(result.details.ok).toBe(true);
    expect(result.content[0]!.text).toContain("0 language problems");
  });
});
