/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Model } from "@earendil-works/pi-ai";
import type { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  classifyPromptFailure,
  parseRetryAfterMs,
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

  it("retries transient 'service is busy' errors on the same model when no backup failover candidate exists", async () => {
    const breaker = new ProviderCircuitBreaker(5, 30_000);
    const models = [
      { provider: "custom", id: "deepseek-v4.1-flash-free", reasoning: false, contextWindow: 128_000 },
    ] as unknown as Model<any>[];

    const runtime = {
      getModels: () => models,
      getAvailable: async () => models,
      getModel: (p: string, id: string) => models.find((m) => m.provider === p && m.id === id),
    } as unknown as ModelRuntime;

    const retryEvents: number[] = [];
    let attempts = 0;
    const result = await runWithSelfHealing({
      session: { model: models[0] },
      runtime,
      circuitBreaker: breaker,
      fallbackSpecs: [],
      metaMap: {},
      retryBaseDelayMs: 0,
      maxSameModelRetries: 2,
      onTransientRetry: ({ attempt }) => retryEvents.push(attempt),
      execute: async () => {
        attempts += 1;
        if (attempts < 3) {
          throw new Error("The service is busy right now. Please try again in a moment.");
        }
        return "recovered-same-model";
      },
    });

    expect(result).toBe("recovered-same-model");
    expect(attempts).toBe(3);
    expect(retryEvents).toEqual([1, 2]);
  });

  it("parses Retry-After seconds, retry-after-ms, and error-message hints clamped safely", () => {
    expect(parseRetryAfterMs({ headers: { "Retry-After": "4" } })).toBe(4_000);
    expect(parseRetryAfterMs({ response: { headers: { "retry-after-ms": "2500" } } })).toBe(2_500);
    expect(parseRetryAfterMs(new Error("Rate limit reached, try again in 3.5 seconds"))).toBe(3_500);
    expect(parseRetryAfterMs({ headers: { "Retry-After": "999" } }, 0, 60_000)).toBe(60_000);
    expect(parseRetryAfterMs(new Error("unrelated error"))).toBe(0);
  });
});
