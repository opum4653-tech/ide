/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { applyAnthropicCacheControl, enableOpenAIParallelToolCalls } from "../../../node/context/cacheControl";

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

  it("keeps Claude routed over OpenAI-compatible endpoints on OpenAI wire rules without Anthropic cache_control", () => {
    const payload = {
      model: "anthropic/claude-sonnet-4",
      messages: [
        { role: "system", content: "You are helpful." },
        { role: "user", content: [{ type: "text", text: "analyze", cache_control: { type: "ephemeral" } }] },
        { role: "assistant", content: "ok" },
      ],
      tools: [{ type: "function", function: { name: "read", parameters: {} } }],
    };

    const result = applyAnthropicCacheControl(payload, { api: "openai-completions" }) as {
      parallel_tool_calls?: boolean;
      messages: Array<{ content: Array<Record<string, unknown>> }>;
    };
    expect(result.parallel_tool_calls).toBe(true);
    expect(result.messages[1]!.content[0]!.cache_control).toBeUndefined();
  });

  it("applies Anthropic cache breakpoints on system/tools and drops incompatible temperature or eager streaming", () => {
    const payload = {
      model: "custom-model",
      system: "System instructions",
      temperature: 0.7,
      thinking: { type: "enabled", budget_tokens: 2048 },
      tools: [{ name: "read", input_schema: {}, eager_input_streaming: true }],
      messages: [
        { role: "user", content: [{ type: "text", text: "hi" }] },
        { role: "assistant", content: [{ type: "text", text: "done" }] },
      ],
    };

    const result = applyAnthropicCacheControl(payload, {
      api: "anthropic-messages",
      compat: { supportsEagerToolInputStreaming: false },
    }) as {
      temperature?: number;
      system: Array<{ cache_control?: { type: string } }>;
      tools: Array<{ eager_input_streaming?: boolean; cache_control?: { type: string } }>;
    };
    expect(result.temperature).toBeUndefined();
    expect(result.system[0]?.cache_control).toEqual({ type: "ephemeral" });
    expect(result.tools[0]?.eager_input_streaming).toBeUndefined();
    expect(result.tools[0]?.cache_control).toEqual({ type: "ephemeral" });
  });
});
