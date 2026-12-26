/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { applyHealedReplace } from "../../../../common/tools/fs/write/editHealing";

describe("editHealing (OpenHands indentation-tolerant fallback)", () => {
  it("matches unique blocks shifted by leading indentation and preserves target base indent", () => {
    const fileContent = [
      "export function demo() {",
      "  if (ready) {",
      "    const count = 1;",
      "    return count;",
      "  }",
      "}",
    ].join("\n");

    const oldBlock = ["if (ready) {", "  const count = 1;", "  return count;", "}"].join("\n");
    const newBlock = ["if (ready) {", "  const count = 2;", "  return count * 10;", "}"].join("\n");

    const res = applyHealedReplace(fileContent, oldBlock, newBlock);
    expect(res.matched).toBe(true);
    expect(res.strategy).toBe("indentAdjusted");
    expect(res.updatedContent).toContain("  if (ready) {\n    const count = 2;\n    return count * 10;\n  }");
  });

  it("refuses ambiguous indent-adjusted blocks when multiple matches exist", () => {
    const content = [
      "function a() {",
      "  if (ok) {",
      "    run();",
      "  }",
      "}",
      "function b() {",
      "    if (ok) {",
      "      run();",
      "    }",
      "}",
    ].join("\n");

    const res = applyHealedReplace(content, "if (ok) {\n  run();\n}", "if (ok) {\n  stop();\n}");
    expect(res.matched).toBe(false);
    expect(res.ambiguous).toBe(true);
    expect(res.occurrences).toBe(2);
  });

  it("heals edit blocks copied from numbered readBatch output (1| text)", () => {
    const content = ["function greet(name) {", "  const hello = 1;", "  return hello;", "}"].join("\n");
    const oldBlock = ["2| function greet(name) {", "3|   const hello = 1;", "4|   return hello;"].join("\n");
    const newBlock = ["2| function greet(name) {", "3|   const hello = 2;", "4|   return hello;"].join("\n");

    const res = applyHealedReplace(content, oldBlock, newBlock);
    expect(res.matched).toBe(true);
    expect(res.strategy).toBe("lineAnchors");
    expect(res.updatedContent).toContain("const hello = 2;");
  });
});
