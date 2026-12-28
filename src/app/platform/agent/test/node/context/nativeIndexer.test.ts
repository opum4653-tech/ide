/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { getNativeIndexer } from "@app/agents/platform";
import { parseCodeFile } from "../../../node/context/codebaseParser";
import { countTextTokens } from "../../../node/context/tokenCount";

function hasCompiledNodeBinary(): boolean {
  const nativeDir = join(process.cwd(), "native");
  if (!existsSync(nativeDir)) return false;
  return readdirSync(nativeDir).some((f) => f.endsWith(".node"));
}

describe("Native Rust N-API Indexer & TypeScript Parity", () => {
  it("computes consistent BPE token counts", () => {
    expect(countTextTokens("")).toBe(0);
    const tokens = countTextTokens("export function greet(name: string) { return `hi ${name}`; }");
    expect(tokens).toBeGreaterThanOrEqual(10);
  });

  it("extracts symbols and edges from TypeScript code", async () => {
    const sample = [
      'import { readFileSync } from "node:fs";',
      "export class WorkspaceIndex {",
      "  runScan(root: string): number {",
      '    readFileSync(root, "utf8");',
      "    return 1;",
      "  }",
      "}",
    ].join("\n");
    const parsed = await parseCodeFile("root1", "src/demo.ts", sample);
    expect(parsed.language).toBe("typescript");
    expect(parsed.symbols.some((s) => s.name === "WorkspaceIndex")).toBe(true);
    expect(parsed.edges.some((e) => e.edgeKind === "import" && e.toTarget === "node:fs")).toBe(true);
  });

  it("exercises native N-API addon when compiled on disk", async () => {
    const native = getNativeIndexer();
    if (!hasCompiledNodeBinary()) {
      return;
    }
    expect(native).not.toBeNull();
    if (!native) return;
    expect(native.nativeIndexerVersion()).toMatch(/^\d+\.\d+\.\d+/);
    const scrubbed = native.scrubSecrets("key=sk-ant-123456789012345678901234", null);
    expect(scrubbed.redactedCount).toBe(1);
    expect(scrubbed.text).toContain("[REDACTED:ANTHROPIC_KEY]");

    const dir = mkdtempSync(join(tmpdir(), "nin-native-walk-"));
    try {
      writeFileSync(join(dir, "sample.ts"), "export function ok() { return 42; }\n", "utf8");
      const files = await native.walkFiles(dir, { computeHash: true });
      expect(files.length).toBe(1);
      expect(files[0]?.relPath).toBe("sample.ts");
      expect(files[0]?.sha256).toMatch(/^[a-f0-9]{64}$/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
