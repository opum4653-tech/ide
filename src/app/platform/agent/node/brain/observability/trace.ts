/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Brain end-to-end correlation/tracing context.
 *
 * This is NOT a new tracing framework: it is a thin, opt-in correlation layer
 * over the existing diagnostics sink (`diagnostics/flightRecorder`). It reuses:
 *   - the existing canonical `traceId` generated at the IPC boundary
 *     (`@app/loggingShared` `generateTraceId`, already threaded through
 *     `agentHost.prompt/steer/followUp` and consumed by billing as the
 *     idempotency key),
 *   - the existing bounded diagnostics span registry (active + completed spans),
 *   - the existing `redactText` / `scrubDiagnosticText` redaction.
 *
 * Responsibilities:
 *   - Own the mapping `sessionId -> active trace` so every Brain event can be
 *     attributed to the correct thread/turn/run.
 *   - Decide (once per trace, deterministically) whether the trace is sampled.
 *   - Provide bounded span helpers so calling code stays free of the enable/disable
 *     branch and cannot leak unbounded state.
 *
 * Guarantees:
 *   - Zero behavior change while `mode === "off"`: span helpers become no-ops and
 *     no diagnostics are emitted.
 *   - No synchronous disk write per span (the flight recorder buffers and only
 *     flushes on error/slow spans).
 *   - No prompt contents, credentials or secrets are ever placed into spans —
 *     only identifiers, labels and durations.
 */

import { LRUCache } from "lru-cache";
import { getAgentHostDeps } from "../../../common/contracts/hostDeps";

export type BrainTracingMode = "off" | "basic" | "verbose";

export interface BrainTraceConfig {
  /** `off` disables all tracing (default). `basic` records phase spans. `verbose` also records per-processor spans. */
  mode: BrainTracingMode;
  /** Deterministic per-trace sampling in the range 0..1. Default 1. */
  sampleRate: number;
  /** Maximum number of simultaneously tracked (active) traces before oldest eviction. */
  maxActiveTraces: number;
  /** Maximum number of spans recorded for a single trace before further spans are dropped. */
  maxSpansPerTrace: number;
}

export interface BrainTraceContext {
  traceId: string;
  sessionId: string;
  runId?: string;
  stepRunId?: string;
  parentSpanId?: string;
}

export interface BrainTraceSpanHandle {
  readonly spanId: string;
  /** True when a real span was opened (tracing enabled + sampled + under budget). */
  readonly enabled: boolean;
  end(extra?: Record<string, unknown>): void;
}

const DEFAULT_CONFIG: BrainTraceConfig = {
  mode: "off",
  sampleRate: 1,
  maxActiveTraces: 128,
  maxSpansPerTrace: 500,
};

function parseMode(value: string | undefined): BrainTracingMode {
  const v = value?.trim().toLowerCase();
  if (v === "basic" || v === "verbose" || v === "off") return v;
  return "off";
}

function parseRate(value: string | undefined): number {
  if (value === undefined) return DEFAULT_CONFIG.sampleRate;
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULT_CONFIG.sampleRate;
  return Math.min(1, Math.max(0, n));
}

function readEnvConfig(): BrainTraceConfig {
  let env: Record<string, string | undefined> = {};
  try {
    env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
  } catch {
    env = {};
  }
  return {
    ...DEFAULT_CONFIG,
    mode: parseMode(env.NINSOR_BRAIN_TRACE),
    sampleRate: parseRate(env.NINSOR_BRAIN_TRACE_SAMPLE),
  };
}

let config: BrainTraceConfig = readEnvConfig();

interface ActiveTrace {
  traceId: string;
  sessionId: string;
  startedAt: number;
  sampled: boolean;
  spanCount: number;
  droppedSpans: number;
}

let activeTraces = new LRUCache<string, ActiveTrace>({ max: DEFAULT_CONFIG.maxActiveTraces });

/** Deterministic FNV-1a hash so sampling decisions are stable per traceId. */
function hashTraceId(traceId: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < traceId.length; i += 1) {
    hash ^= traceId.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function isSampled(traceId: string, rate: number): boolean {
  if (rate >= 1) return true;
  if (rate <= 0) return false;
  return hashTraceId(traceId) % 10_000 < Math.floor(rate * 10_000);
}

export function getBrainTraceConfig(): BrainTraceConfig {
  return { ...config };
}

/** Programmatic override for dev/profiling/production. Returns the effective config. */
export function configureBrainTracing(patch: Partial<BrainTraceConfig>): BrainTraceConfig {
  const prevMax = config.maxActiveTraces;
  config = {
    ...config,
    ...(patch.mode !== undefined ? { mode: patch.mode } : {}),
    ...(patch.sampleRate !== undefined ? { sampleRate: Math.min(1, Math.max(0, patch.sampleRate)) } : {}),
    ...(patch.maxActiveTraces !== undefined ? { maxActiveTraces: Math.max(1, patch.maxActiveTraces) } : {}),
    ...(patch.maxSpansPerTrace !== undefined ? { maxSpansPerTrace: Math.max(1, patch.maxSpansPerTrace) } : {}),
  };
  if (config.maxActiveTraces !== prevMax) {
    const entries = [...activeTraces.entries()];
    activeTraces = new LRUCache<string, ActiveTrace>({ max: config.maxActiveTraces });
    for (const [k, v] of entries) activeTraces.set(k, v);
  }
  return getBrainTraceConfig();
}

export function isBrainTracingEnabled(): boolean {
  return config.mode !== "off";
}

/**
 * Register (or refresh) the active trace for a session. Called at the IPC entry
 * point with the canonical `traceId` so the Brain can attribute its work to the
 * originating user request. Bounded: evicts the oldest trace past `maxActiveTraces`.
 */
export function beginTrace(sessionId: string, traceId?: string): ActiveTrace {
  const id = traceId?.trim() || sessionId;
  const existing = activeTraces.get(sessionId);
  if (existing && existing.traceId === id) return existing;
  const entry: ActiveTrace = {
    traceId: id,
    sessionId,
    startedAt: Date.now(),
    sampled: isSampled(id, config.sampleRate),
    spanCount: 0,
    droppedSpans: 0,
  };
  activeTraces.set(sessionId, entry);
  return entry;
}

/** End the trace for a session. Only clears when `traceId` matches (or is omitted). */
export function endTrace(sessionId: string, traceId?: string): void {
  const existing = activeTraces.get(sessionId);
  if (!existing) return;
  if (traceId && existing.traceId !== traceId.trim()) return;
  activeTraces.delete(sessionId);
}

export function getActiveTrace(sessionId: string): ActiveTrace | undefined {
  return activeTraces.get(sessionId);
}

/**
 * Resolve a trace context for `sessionId`, or `undefined` when tracing is
 * disabled, the trace is unsampled, or `level: "verbose"` was required but the
 * mode is only `basic`. Callers use the result as a cheap enable/disable gate.
 */
export function resolveTraceContext(
  sessionId: string,
  extra?: { runId?: string; stepRunId?: string; parentSpanId?: string },
  level: "basic" | "verbose" = "basic",
): BrainTraceContext | undefined {
  if (config.mode === "off") return undefined;
  if (level === "verbose" && config.mode !== "verbose") return undefined;
  const trace = activeTraces.get(sessionId);
  if (!trace || !trace.sampled) return undefined;
  return {
    traceId: trace.traceId,
    sessionId,
    ...(extra?.runId ? { runId: extra.runId } : {}),
    ...(extra?.stepRunId ? { stepRunId: extra.stepRunId } : {}),
    ...(extra?.parentSpanId ? { parentSpanId: extra.parentSpanId } : {}),
  };
}

/**
 * Open a bounded span for `name`, or a no-op handle when `ctx` is undefined.
 * The name is a static label; `detail` must never contain user data.
 */
export function beginTraceSpan(name: string, ctx: BrainTraceContext | undefined, detail?: string): BrainTraceSpanHandle {
  if (!ctx) return NOOP_SPAN;
  const trace = activeTraces.get(ctx.sessionId);
  if (!trace) return NOOP_SPAN;
  if (trace.spanCount >= config.maxSpansPerTrace) {
    trace.droppedSpans += 1;
    return NOOP_SPAN;
  }
  trace.spanCount += 1;
  const diagnostics = getAgentHostDeps().diagnostics;
  const spanId =
    diagnostics?.beginSpan(name, {
      sessionId: ctx.sessionId,
      traceId: ctx.traceId,
      ...(ctx.parentSpanId ? { parentSpanId: ctx.parentSpanId } : {}),
      ...(detail ? { detail } : {}),
    }) ?? `noop:${name}:${Date.now()}`;
  let ended = false;
  return {
    spanId,
    enabled: true,
    end: (extra) => {
      if (ended) return;
      ended = true;
      diagnostics?.endSpan(spanId, {
        category: "agent",
        warnThresholdMs: 20_000,
        ...(extra ? { detail: JSON.stringify(extra).slice(0, 400) } : {}),
      });
    },
  };
}

const NOOP_SPAN: BrainTraceSpanHandle = {
  spanId: "",
  enabled: false,
  end: () => undefined,
};

/** Wrap a synchronous operation in a span. */
export function withTraceSpan<T>(name: string, ctx: BrainTraceContext | undefined, fn: () => T): T {
  const span = beginTraceSpan(name, ctx);
  try {
    return fn();
  } finally {
    span.end();
  }
}

/** Wrap an asynchronous operation in a span (records an error if it rejects). */
export async function withTraceSpanAsync<T>(
  name: string,
  ctx: BrainTraceContext | undefined,
  fn: () => Promise<T>,
): Promise<T> {
  const span = beginTraceSpan(name, ctx);
  try {
    return await fn();
  } catch (error) {
    span.end(error instanceof Error ? { error: error.name } : { error: "error" });
    throw error;
  } finally {
    span.end();
  }
}

/**
 * Record a discrete point event on a trace. Only emitted in `verbose` mode to
 * keep event volume bounded. `data` must be identifiers/counters only.
 */
export function recordTraceEvent(
  level: "debug" | "info" | "warn" | "error",
  message: string,
  ctx: BrainTraceContext | undefined,
  data?: Record<string, unknown>,
): void {
  if (!ctx) return;
  if (config.mode !== "verbose") return;
  getAgentHostDeps().diagnostics?.record("agent", message, {
    level,
    message,
    sessionId: ctx.sessionId,
    traceId: ctx.traceId,
    ...(data ? { meta: data } : {}),
  });
}

export function __resetBrainTraceForTest(): void {
  activeTraces.clear();
  config = { ...DEFAULT_CONFIG };
}

export function __setBrainTraceConfigForTest(patch: Partial<BrainTraceConfig>): BrainTraceConfig {
  return configureBrainTracing(patch);
}
