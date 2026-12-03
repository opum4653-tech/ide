/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { computeUnifiedDiff, summarizeDiff } from "./unifiedDiff";

describe("computeUnifiedDiff", () => {
  it("computes minimal contextual diff for small edits", () => {
    const oldText = ["a", "b", "c", "d", "e", "f", "g"].join("\n");
    const newText = ["a", "b", "c", "X", "e", "f", "g"].join("\n");
    const diff = computeUnifiedDiff(oldText, newText, 1);

    expect(diff).toEqual([
      { kind: "context", oldLine: 3, newLine: 3, text: "c" },
      { kind: "del", oldLine: 4, text: "d" },
      { kind: "add", newLine: 4, text: "X" },
      { kind: "context", oldLine: 5, newLine: 5, text: "e" },
    ]);
  });

  it("handles huge files quickly via prefix/suffix trimming and bounded fallback", () => {
    const lines = Array.from({ length: 3500 }, (_, i) => `const line${i} = ${i};`);
    const edited = [...lines];
    edited[1800] = "const line1800 = 999999;";

    const t0 = performance.now();
    const smallEditDiff = computeUnifiedDiff(lines.join("\n"), edited.join("\n"), 2);
    const smallElapsed = performance.now() - t0;

    expect(smallElapsed).toBeLessThan(200);
    expect(summarizeDiff(smallEditDiff)).toMatchObject({ added: 1, removed: 1, context: 4 });

    const completelyDifferent = Array.from({ length: 1200 }, (_, i) => `let alt${i} = "${i}";`).join("\n");
    const t1 = performance.now();
    const rewriteDiff = computeUnifiedDiff(lines.slice(0, 1200).join("\n"), completelyDifferent, 2);
    const rewriteElapsed = performance.now() - t1;

    expect(rewriteElapsed).toBeLessThan(200);
    expect(summarizeDiff(rewriteDiff)).toMatchObject({ added: 1200, removed: 1200 });
  });
});
