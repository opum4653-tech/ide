/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { compressSequentialLineAnchors, spillAndBoundToolOutput } from "../../../node/tools/common/toolOutput";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("toolOutput disk spill", () => {
  it("returns text unchanged when within char and line limits", async () => {
    const dir = mkdtempSync(join(tmpdir(), "tool-output-test-"));
    tempDirs.push(dir);

    const res = await spillAndBoundToolOutput("line1\nline2", {
      directory: dir,
      maxChars: 1_000,
      maxLines: 50,
      formatTruncated: (raw, limit) => raw.slice(0, limit),
    });

    expect(res.truncated).toBe(false);
    expect(res.outputPath).toBeUndefined();
    expect(res.text).toBe("line1\nline2");
  });

  it("writes full untruncated output to disk when limits are exceeded", async () => {
    const dir = mkdtempSync(join(tmpdir(), "tool-output-test-"));
    tempDirs.push(dir);
    const full = Array.from({ length: 120 }, (_, i) => `line-${i}: ${"x".repeat(40)}`).join("\n");

    const res = await spillAndBoundToolOutput(full, {
      directory: dir,
      maxChars: 800,
      maxLines: 50,
      formatTruncated: (raw, limit) => raw.slice(0, limit),
    });

    expect(res.truncated).toBe(true);
    expect(res.outputPath).toBeDefined();
    expect(res.text).toContain("full output saved to");
    expect(res.text).toContain(res.outputPath!);
    expect(readFileSync(res.outputPath!, "utf8")).toBe(full);
  });

  it("compresses sequential read line numbers to line 1 and every 10th line anchor", () => {
    const sample = Array.from({ length: 22 }, (_, i) => `  ${i + 1}| const x${i + 1} = ${i + 1};`).join("\n");
    const compressed = compressSequentialLineAnchors(sample);
    const out = compressed.split("\n");
    expect(out[0]).toBe("L1| const x1 = 1;");
    expect(out[1]).toBe("const x2 = 2;");
    expect(out[9]).toBe("L10| const x10 = 10;");
    expect(out[19]).toBe("L20| const x20 = 20;");
  });
});
