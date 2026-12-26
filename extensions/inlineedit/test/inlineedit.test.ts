/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { buildInlineEditPrompt, generateInlineEdit, stripMarkdownCodeFence } from "../inlineedit";

describe("inlineedit extension", () => {
  it("strips markdown fences and replaces only the targeted line range preserving CRLF", async () => {
    const original = "line1\r\nfunction oldFn() {\r\n  return 1;\r\n}\r\nline5";
    expect(stripMarkdownCodeFence("```ts\nconst x = 1;\n```")).toBe("const x = 1;");

    const built = buildInlineEditPrompt({
      path: "src/demo.ts",
      language: "typescript",
      content: original,
      startLine: 2,
      endLine: 4,
      instruction: "Return 2 instead of 1",
    });
    expect(built.clampedStart).toBe(2);
    expect(built.clampedEnd).toBe(4);
    expect(built.userPrompt).toContain("<target lines=\"2-4\">");

    const res = await generateInlineEdit(
      {
        path: "src/demo.ts",
        language: "typescript",
        content: original,
        startLine: 2,
        endLine: 4,
        instruction: "Return 2 instead of 1",
      },
      async () => "```ts\nfunction oldFn() {\n  return 2;\n}\n```",
    );
    expect(res.modifiedContent).toBe("line1\r\nfunction oldFn() {\r\n  return 2;\r\n}\r\nline5");
  });
});
