/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { buildInlineCompletionPrompt, generateInlineCompletion, sanitizeCompletionText } from "../autocomplete";

describe("autocomplete extension", () => {
  it("slices FIM prefix/suffix around cursor and sanitizes code fences/marker tags", async () => {
    const content = ["function add(a: number, b: number) {", "  return ", "}"].join("\n");
    const prompt = buildInlineCompletionPrompt({
      path: "math.ts",
      language: "typescript",
      content,
      cursorLine: 2,
      cursorColumn: 10,
    });
    expect(prompt.userPrompt).toContain("<prefix>\nfunction add(a: number, b: number) {\n  return \n</prefix>");
    expect(prompt.userPrompt).toContain("<suffix>\n\n}\n</suffix>");
    expect(sanitizeCompletionText("```ts\na + b;\n```")).toBe("a + b;");

    const out = await generateInlineCompletion(
      { path: "math.ts", language: "typescript", content, cursorLine: 2, cursorColumn: 10 },
      async () => "```ts\na + b;\n```",
    );
    expect(out.completion).toBe("a + b;");
  });
});
