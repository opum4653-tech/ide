/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * High-resolution per-turn latency and token-efficiency telemetry for portable agent execution.
 * Tracks TTFT, thinking duration, generation duration, tool wait time, LLM turn counts,
 * cache hit ratio, failed tool calls, and token spend without requiring any host UI or Electron APIs.
 */

import { LRUCache } from "lru-cache";

export interface TurnTelemetryMetrics {
  readonly sessionId: string;
  readonly startedAt: number;
  readonly endedAt?: number;
  readonly totalDurationMs: number;
  readonly ttftMs?: number;
  readonly thinkingMs: number;
  readonly generationMs: number;
  readonly toolWaitMs: number;
  readonly llmTurns: number;
  readonly toolCalls: number;
  readonly failedToolCalls: number;
  readonly uncachedInputTokens: number;
  readonly cachedTokens: number;
  readonly cacheWriteTokens: number;
  readonly outputTokens: number;
  readonly thinkingTokens: number;
  readonly totalTokens: number;
  readonly cacheHitRatio: number;
  readonly metricsSource?: "provider" | "unavailable";
  readonly metricAvailability?: {
    readonly uncachedInputTokens: boolean;
    readonly cachedTokens: boolean;
    readonly cacheWriteTokens: boolean;
    readonly outputTokens: boolean;
    readonly thinkingTokens: boolean;
    readonly totalTokens: boolean;
  };
  readonly stopReason?: string;
  readonly errorMessage?: string;
}

export interface TurnTelemetryUsagePayload {
  readonly promptTokens?: number;
  readonly input?: number;
  readonly completionTokens?: number;
  readonly output?: number;
  readonly totalTokens?: number;
  readonly cacheRead?: number;
  readonly cacheWrite?: number;
  readonly reasoning?: number;
  readonly reasoningTokens?: number;
  readonly thinkingTokens?: number;
}

export interface TurnTelemetryEventInput {
  readonly type?: string;
  readonly toolCallId?: string;
  readonly isError?: boolean;
  readonly stopReason?: string;
  readonly errorMessage?: string;
  readonly assistantMessageEvent?: {
    readonly type?: string;
    readonly delta?: string;
    readonly content?: string;
    readonly message?: {
      readonly stopReason?: string;
      readonly errorMessage?: string;
      readonly usage?: TurnTelemetryUsagePayload;
    };
  };
  readonly message?: {
    readonly role?: string;
    readonly stopReason?: string;
    readonly errorMessage?: string;
    readonly usage?: TurnTelemetryUsagePayload;
  };
}

interface LlmStepUsage {
  uncached: number;
  cached: number;
  cacheWrite: number;
  output: number;
  thinking: number;
  total: number;
}

interface ActiveTurnState {
  sessionId: string;
  startedAt: number;
  endedAt?: number;
  firstTokenAt?: number;
  thinkingStartedAt?: number;
  thinkingMs: number;
  textStartedAt?: number;
  generationMs: number;
  activeToolStarts: Map<string, number>;
  toolWaitMs: number;
  llmTurns: number;
  toolCalls: number;
  failedToolCalls: number;
  usageByLlmStep: Map<number, LlmStepUsage>;
  metricAvailability: {
    uncachedInputTokens: boolean;
    cachedTokens: boolean;
    cacheWriteTokens: boolean;
    outputTokens: boolean;
    thinkingTokens: boolean;
    totalTokens: boolean;
  };
  stopReason?: string;
  errorMessage?: string;
}

const MAX_COMPLETED_SESSIONS = 256;

export class TurnTelemetryTracker {
  private readonly active = new Map<string, ActiveTurnState>();
  private readonly completed = new LRUCache<string, TurnTelemetryMetrics>({ max: MAX_COMPLETED_SESSIONS });

  beginTurn(sessionId: string, now = Date.now()): void {
    const sid = sessionId.trim() || "default";
    this.active.set(sid, {
      sessionId: sid,
      startedAt: now,
      thinkingMs: 0,
      generationMs: 0,
      activeToolStarts: new Map(),
      toolWaitMs: 0,
      llmTurns: 0,
      toolCalls: 0,
      failedToolCalls: 0,
      usageByLlmStep: new Map(),
      metricAvailability: {
        uncachedInputTokens: false,
        cachedTokens: false,
        cacheWriteTokens: false,
        outputTokens: false,
        thinkingTokens: false,
        totalTokens: false,
      },
    });
  }

  recordEvent(sessionId: string, event: TurnTelemetryEventInput, now = Date.now()): TurnTelemetryMetrics | undefined {
    const sid = sessionId.trim() || "default";
    const type = event.type ?? "";
    if (type === "agent_start") {
      this.beginTurn(sid, now);
      return undefined;
    }

    let state = this.active.get(sid);
    if (!state) {
      if (type === "agent_settled") return this.completed.get(sid);
      this.beginTurn(sid, now);
      state = this.active.get(sid)!;
    }

    if (type === "turn_start") {
      state.llmTurns += 1;
      return undefined;
    }

    if (type === "message_update") {
      const ame = event.assistantMessageEvent;
      const ameType = ame?.type ?? "";
      if (
        state.firstTokenAt === undefined &&
        (ameType === "thinking_delta" ||
          ameType === "text_delta" ||
          ameType === "thinking_start" ||
          ameType === "toolcall_start")
      ) {
        state.firstTokenAt = now;
      }

      if (ameType === "thinking_start" || (ameType === "thinking_delta" && state.thinkingStartedAt === undefined)) {
        state.thinkingStartedAt ??= now;
      } else if (ameType === "thinking_end") {
        if (state.thinkingStartedAt !== undefined) {
          state.thinkingMs += Math.max(0, now - state.thinkingStartedAt);
          state.thinkingStartedAt = undefined;
        }
      } else if (ameType === "text_delta" && state.textStartedAt === undefined) {
        state.textStartedAt = now;
      } else if (ameType === "text_end") {
        if (state.textStartedAt !== undefined) {
          state.generationMs += Math.max(0, now - state.textStartedAt);
          state.textStartedAt = undefined;
        }
      } else if (ameType === "done" || ameType === "error") {
        this.closeOpenPhaseTimers(state, now);
        this.absorbUsage(state, ame?.message?.usage);
        if (ame?.message?.stopReason) state.stopReason = ame.message.stopReason;
        if (ame?.message?.errorMessage) state.errorMessage = ame.message.errorMessage;
      }
      return undefined;
    }

    if (type === "tool_execution_start") {
      state.toolCalls += 1;
      if (event.toolCallId) {
        state.activeToolStarts.set(event.toolCallId, now);
      }
      return undefined;
    }

    if (type === "tool_execution_end") {
      if (event.isError) state.failedToolCalls += 1;
      if (event.toolCallId) {
        const started = state.activeToolStarts.get(event.toolCallId);
        if (started !== undefined) {
          state.toolWaitMs += Math.max(0, now - started);
          state.activeToolStarts.delete(event.toolCallId);
        }
      }
      return undefined;
    }

    if (type === "message_end" && event.message?.role === "assistant") {
      this.closeOpenPhaseTimers(state, now);
      this.absorbUsage(state, event.message.usage);
      if (event.message.stopReason) state.stopReason = event.message.stopReason;
      if (event.message.errorMessage) state.errorMessage = event.message.errorMessage;
      return undefined;
    }

    if (type === "turn_end" && event.message) {
      this.closeOpenPhaseTimers(state, now);
      if (event.message.usage) this.absorbUsage(state, event.message.usage);
      if (event.message.stopReason) state.stopReason = event.message.stopReason;
      if (event.message.errorMessage) state.errorMessage = event.message.errorMessage;
      return undefined;
    }

    if (type === "agent_end" || type === "agent_settled") {
      this.closeOpenPhaseTimers(state, now);
      if (event.message?.usage) this.absorbUsage(state, event.message.usage);
      state.endedAt = now;
      if (event.stopReason) state.stopReason = event.stopReason;
      if (event.errorMessage) state.errorMessage = event.errorMessage;
      const snapshot = toSnapshot(state);
      if (type === "agent_settled") {
        this.active.delete(sid);
      }
      this.storeCompleted(sid, snapshot);
      return snapshot;
    }

    return undefined;
  }

  getSnapshot(sessionId: string): TurnTelemetryMetrics | undefined {
    const sid = sessionId.trim() || "default";
    const activeState = this.active.get(sid);
    if (activeState) return toSnapshot(activeState);
    return this.completed.get(sid);
  }

  reset(sessionId?: string): void {
    if (sessionId) {
      this.active.delete(sessionId);
      this.completed.delete(sessionId);
      return;
    }
    this.active.clear();
    this.completed.clear();
  }

  private closeOpenPhaseTimers(state: ActiveTurnState, now: number): void {
    if (state.thinkingStartedAt !== undefined) {
      state.thinkingMs += Math.max(0, now - state.thinkingStartedAt);
      state.thinkingStartedAt = undefined;
    }
    if (state.textStartedAt !== undefined) {
      state.generationMs += Math.max(0, now - state.textStartedAt);
      state.textStartedAt = undefined;
    }
    for (const [id, started] of state.activeToolStarts) {
      state.toolWaitMs += Math.max(0, now - started);
      state.activeToolStarts.delete(id);
    }
  }

  private absorbUsage(state: ActiveTurnState, usage: TurnTelemetryUsagePayload | undefined): void {
    if (!usage) return;
    const hasUncached = typeof usage.promptTokens === "number" || typeof usage.input === "number";
    const hasCached = typeof usage.cacheRead === "number";
    const hasCacheWrite = typeof usage.cacheWrite === "number";
    const hasOutput = typeof usage.completionTokens === "number" || typeof usage.output === "number";
    const hasThinking =
      typeof usage.thinkingTokens === "number" ||
      typeof usage.reasoningTokens === "number" ||
      typeof usage.reasoning === "number";
    const hasTotal = typeof usage.totalTokens === "number" || hasUncached || hasCached || hasOutput;

    state.metricAvailability.uncachedInputTokens ||= hasUncached;
    state.metricAvailability.cachedTokens ||= hasCached;
    state.metricAvailability.cacheWriteTokens ||= hasCacheWrite;
    state.metricAvailability.outputTokens ||= hasOutput;
    state.metricAvailability.thinkingTokens ||= hasThinking;
    state.metricAvailability.totalTokens ||= hasTotal;

    const uncached = Number(usage.promptTokens ?? usage.input ?? 0) || 0;
    const cacheRead = Number(usage.cacheRead ?? 0) || 0;
    const cacheWrite = Number(usage.cacheWrite ?? 0) || 0;
    const out = Number(usage.completionTokens ?? usage.output ?? 0) || 0;
    const think = Number(usage.thinkingTokens ?? usage.reasoningTokens ?? usage.reasoning ?? 0) || 0;
    const total = Number(usage.totalTokens ?? uncached + cacheRead + out) || uncached + cacheRead + out;

    const stepKey = Math.max(1, state.llmTurns);
    const prev = state.usageByLlmStep.get(stepKey) ?? {
      uncached: 0,
      cached: 0,
      cacheWrite: 0,
      output: 0,
      thinking: 0,
      total: 0,
    };
    state.usageByLlmStep.set(stepKey, {
      uncached: Math.max(prev.uncached, uncached),
      cached: Math.max(prev.cached, cacheRead),
      cacheWrite: Math.max(prev.cacheWrite, cacheWrite),
      output: Math.max(prev.output, out),
      thinking: Math.max(prev.thinking, think),
      total: Math.max(prev.total, total),
    });
  }

  private storeCompleted(sessionId: string, metrics: TurnTelemetryMetrics): void {
    this.completed.set(sessionId, metrics);
  }
}

function toSnapshot(state: ActiveTurnState): TurnTelemetryMetrics {
  const end = state.endedAt ?? Date.now();
  let uncachedInputTokens = 0;
  let cachedTokens = 0;
  let cacheWriteTokens = 0;
  let outputTokens = 0;
  let thinkingTokens = 0;
  let totalTokens = 0;
  for (const step of state.usageByLlmStep.values()) {
    uncachedInputTokens += step.uncached;
    cachedTokens += step.cached;
    cacheWriteTokens += step.cacheWrite;
    outputTokens += step.output;
    thinkingTokens += step.thinking;
    totalTokens += step.total;
  }
  const denom = cachedTokens + uncachedInputTokens;
  return {
    sessionId: state.sessionId,
    startedAt: state.startedAt,
    ...(state.endedAt !== undefined ? { endedAt: state.endedAt } : {}),
    totalDurationMs: Math.max(0, end - state.startedAt),
    ...(state.firstTokenAt !== undefined ? { ttftMs: Math.max(0, state.firstTokenAt - state.startedAt) } : {}),
    thinkingMs: state.thinkingMs,
    generationMs: state.generationMs,
    toolWaitMs: state.toolWaitMs,
    llmTurns: Math.max(1, state.llmTurns),
    toolCalls: state.toolCalls,
    failedToolCalls: state.failedToolCalls,
    uncachedInputTokens,
    cachedTokens,
    cacheWriteTokens,
    outputTokens,
    thinkingTokens,
    totalTokens,
    cacheHitRatio: denom > 0 ? Number((cachedTokens / denom).toFixed(4)) : 0,
    metricsSource: Object.values(state.metricAvailability).some(Boolean) ? "provider" : "unavailable",
    metricAvailability: { ...state.metricAvailability },
    ...(state.stopReason ? { stopReason: state.stopReason } : {}),
    ...(state.errorMessage ? { errorMessage: state.errorMessage } : {}),
  };
}
