/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { applyAnthropicCacheControl, enableOpenAIParallelToolCalls } from "./cacheControl";

describe("provider payload normalization", () => {
  it("sets parallel_tool_calls=true for OpenAI-compatible function-tool requests", () => {
    const payload = {
      model: "deepseek/deepseek-v4.1-flash:free",
      messages: [{ role: "user", content: "review" }],
      tools: [{ type: "function", function: { name: "read", parameters: {} } }],
    };

    const result = applyAnthropicCacheControl(payload) as Record<string, unknown>;
    expect(result.parallel_tool_calls).toBe(true);
  });

  it("preserves explicit parallel_tool_calls=false and avoids non-OpenAI schemas", () => {
    const explicit = enableOpenAIParallelToolCalls({
      tools: [{ type: "function", function: { name: "read" } }],
      parallel_tool_calls: false,
    }) as Record<string, unknown>;
    expect(explicit.parallel_tool_calls).toBe(false);

    const geminiLike = applyAnthropicCacheControl({
      model: "gemini-2.5-pro",
      contents: [{ parts: [{ text: "hi" }] }],
      tools: [{ functionDeclarations: [{ name: "read" }] }],
    }) as Record<string, unknown>;
    expect(geminiLike.parallel_tool_calls).toBeUndefined();
  });
});
