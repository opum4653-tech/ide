/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { UnifiedSearchEngine } from "../searchEngine";

describe("UnifiedSearchEngine external directory grep & find", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  it("searches authorized external directories via ripgrep and file discovery without workspace-root escape errors", async () => {
    const base = mkdtempSync(join(tmpdir(), "ninsor-ext-search-"));
    tempDirs.push(base);
    const workspace = join(base, "workspace");
    const external = join(base, "downloads-imei");
    mkdirSync(workspace, { recursive: true });
    mkdirSync(join(external, "mtkclient"), { recursive: true });
    writeFileSync(join(external, "mtkclient", "mtk_crypto.py"), "def decode_imei(buf):\n    return buf\n", "utf8");
    writeFileSync(join(external, ".env"), "imei=should_be_shielded\n", "utf8");

    const engine = new UnifiedSearchEngine();
    try {
      const grepRes = await engine.grep(workspace, {
        pattern: "decode_imei",
        externalPath: external,
        allowOutsideRoot: true,
        maxMatches: 20,
      });
      expect(grepRes.matches.some((m) => m.file.includes("mtk_crypto.py") && m.text.includes("decode_imei"))).toBe(true);
      expect(grepRes.matches.some((m) => m.file.includes(".env"))).toBe(false);

      const findRes = await engine.findFiles(workspace, {
        pattern: "*.py",
        externalPath: external,
        allowOutsideRoot: true,
        limit: 20,
      });
      expect(findRes.files.some((f) => f.baseName === "mtk_crypto.py")).toBe(true);
      expect(findRes.files.some((f) => f.baseName === ".env")).toBe(false);
    } finally {
      engine.disposeAll();
    }
  });
});
