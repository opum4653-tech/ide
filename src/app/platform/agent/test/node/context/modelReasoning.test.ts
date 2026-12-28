/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import {
  inferModelCompatHints,
  inferModelReasoningCapability,
  stripCrossApiCompatHints,
} from "../../../node/context/modelReasoning";

describe("modelReasoning API-aware inference & proxy compat", () => {
  it("does not force reasoning=true on unknown custom models merely because api=anthropic-messages", () => {
    expect(inferModelReasoningCapability("custom-proxy-chat", "custom", "anthropic-messages")).toBe(false);
    expect(inferModelReasoningCapability("claude-sonnet-4-5", "custom_anthropic", "anthropic-messages")).toBe(true);
    expect(inferModelReasoningCapability("claude-3-5-haiku", "anthropic", "anthropic-messages")).toBe(true);
    expect(inferModelReasoningCapability("custom-proxy-chat", "custom", "anthropic-messages", false, true)).toBe(false);
  });

  it("assigns conservative proxy compat flags for third-party /messages and custom /chat/completions relays", () => {
    const anthropicProxyCompat = inferModelCompatHints(
      "claude-sonnet-4-5",
      "custom_anthropic",
      "https://relay.example.com/v1",
      undefined,
      true,
      "anthropic-messages",
    );
    expect(anthropicProxyCompat).toEqual({
      supportsEagerToolInputStreaming: false,
      allowEmptySignature: true,
      supportsMessageThreads: false,
    });

    const openaiProxyCompat = inferModelCompatHints(
      "deepseek-v3",
      "custom",
      "https://relay.example.com/v1",
      undefined,
      true,
      "openai-completions",
    );
    expect(openaiProxyCompat).toMatchObject({
      supportsReasoningEffort: true,
      supportsStore: false,
      supportsDeveloperRole: false,
      requiresReasoningContentOnAssistantMessages: true,
    });
  });

  it("strips cross-protocol compat keys when switching a provider between OpenAI and Anthropic formats", () => {
    const strippedForAnthropic = stripCrossApiCompatHints(
      {
        supportsReasoningEffort: true,
        supportsStore: false,
        requiresReasoningContentOnAssistantMessages: true,
        allowEmptySignature: true,
      },
      "anthropic-messages",
    );
    expect(strippedForAnthropic).toEqual({ allowEmptySignature: true });

    const strippedForOpenAI = stripCrossApiCompatHints(
      {
        supportsEagerToolInputStreaming: false,
        allowEmptySignature: true,
        supportsStore: false,
      },
      "openai-completions",
    );
    expect(strippedForOpenAI).toEqual({ supportsStore: false });
  });
});
