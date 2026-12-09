/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Model } from "@earendil-works/pi-ai";
import type { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  classifyPromptFailure,
  ProviderCircuitBreaker,
  resetProviderCircuitBreakerForTests,
  runWithSelfHealing,
  selectFailoverModel,
} from "../failoverPolicy";

afterEach(() => {
  resetProviderCircuitBreakerForTests();
});

describe("P2.6 Provider Failover Circuit Breaker & Overflow Self-Healing", () => {
  it("classifies abort, context overflow, transient provider errors, and fatal errors accurately", () => {
    expect(classifyPromptFailure(Object.assign(new Error("cancelled"), { name: "AbortError" }))).toBe("abort");
    expect(classifyPromptFailure(new Error("prompt is too long: maximum context length exceeded"))).toBe("context_overflow");
    expect(classifyPromptFailure(new Error("HTTP 429 rate limit exceeded"))).toBe("transient_provider");
    expect(classifyPromptFailure(new Error("HTTP 529 Anthropic overloaded"))).toBe("transient_provider");
    expect(classifyPromptFailure(new Error("401 invalid api key"))).toBe("fatal");
  });

  it("trips circuit breaker on consecutive transient failures, respects cooldown, and skips policy/disabled candidates", async () => {
    const breaker = new ProviderCircuitBreaker(2, 30_000);
    expect(breaker.isOpen("openai/gpt-4o", 1000)).toBe(false);
    breaker.recordFailure("openai/gpt-4o", 1000);
    expect(breaker.isOpen("openai/gpt-4o", 1001)).toBe(false);
    breaker.recordFailure("openai/gpt-4o", 1002);
    expect(breaker.isOpen("openai/gpt-4o", 5000)).toBe(true);
    expect(breaker.isOpen("openai/gpt-4o", 35_000)).toBe(false);

    const models = [
      { provider: "openai", id: "gpt-4o", reasoning: true, contextWindow: 128_000 },
      { provider: "openai", id: "gpt-4o-blocked", reasoning: true, contextWindow: 128_000 },
      { provider: "google", id: "gemini-2.5-pro", reasoning: true, contextWindow: 1_000_000 },
      { provider: "anthropic", id: "claude-sonnet-4-6", reasoning: true, contextWindow: 200_000 },
    ] as unknown as Model<any>[];

    const runtime = {
      getModels: () => models,
      getAvailable: async () => models,
      getModel: (p: string, id: string) => models.find((m) => m.provider === p && m.id === id),
    } as unknown as ModelRuntime;

    const picked = await selectFailoverModel({
      runtime,
      currentModel: models[0],
      circuitBreaker: breaker,
      fallbackSpecs: ["openai/gpt-4o-blocked", "google/gemini-2.5-pro", "anthropic/claude-sonnet-4-6"],
      metaMap: { google: { enabled: false } },
      enforcePolicy: async (qid) => {
        if (qid === "openai/gpt-4o-blocked") {
          throw new Error("Policy blocked candidate");
        }
      },
    });

    expect(picked?.qualifiedId).toBe("anthropic/claude-sonnet-4-6");
  });

  it("recovers mid-turn from context overflow via compact()+retry and from 429 via policy-checked failover", async () => {
    const breaker = new ProviderCircuitBreaker(1, 30_000);
    const models = [
      { provider: "openai", id: "gpt-4o", reasoning: true, contextWindow: 128_000 },
      { provider: "anthropic", id: "claude-sonnet-4-6", reasoning: true, contextWindow: 200_000 },
    ] as unknown as Model<any>[];

    const runtime = {
      getModels: () => models,
      getAvailable: async () => models,
      getModel: (p: string, id: string) => models.find((m) => m.provider === p && m.id === id),
    } as unknown as ModelRuntime;

    const session = {
      model: models[0],
      memoryStatePreserved: "intact",
      compact: vi.fn(async () => undefined),
      setModel: vi.fn(async (m: Model<any>) => {
        session.model = m;
      }),
    };

    const compactEvents: string[] = [];
    const failoverEvents: string[] = [];

    let callCount = 0;
    const result = await runWithSelfHealing({
      session,
      runtime,
      circuitBreaker: breaker,
      fallbackSpecs: ["anthropic/claude-sonnet-4-6"],
      metaMap: {},
      enforcePolicy: async () => undefined,
      onCompactionRecovery: ({ reason }) => compactEvents.push(reason),
      onModelFailover: ({ fromModelId, toModelId }) => failoverEvents.push(`${fromModelId}->${toModelId}`),
      execute: async () => {
        callCount += 1;
        if (callCount === 1) throw new Error("maximum context length exceeded (413)");
        if (callCount === 2) throw new Error("HTTP 429 Too Many Requests");
        return "recovered-ok";
      },
    });

    expect(result).toBe("recovered-ok");
    expect(session.compact).toHaveBeenCalledTimes(1);
    expect(session.setModel).toHaveBeenCalledTimes(1);
    expect(session.model).toBe(models[1]);
    expect(session.memoryStatePreserved).toBe("intact");
    expect(compactEvents).toHaveLength(1);
    expect(failoverEvents).toEqual(["openai/gpt-4o->anthropic/claude-sonnet-4-6"]);
  });
});
