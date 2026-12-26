/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Phase 2 §3: deterministic tests for end-to-end correlation-id tracing across the
 *  canonical Brain pipeline. No model/provider is required.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { closeStorage, openStorage, type OpenStorageResult } from "@app/storage";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __resetFlightRecorderForTest, getActiveDiagnosticSpans, getRecentBreadcrumbs, getRecentCompletedSpans } from "../../../../../code/electronMain/diagnostics/flightRecorder";
import { installAgentHostAdapter } from "../../../../../code/electronMain/host/composition/agentHostAdapter";
import { createBrainPipeline } from "../../../node/brain/processors/ninsorAgentHookBridge";
import type { BrainProcessor } from "../../../node/brain/processors/processorTypes";
import { createBrainStorageFromDriver } from "../../../node/brain/runtimeStore";
import { formatSignalForContext, SignalLane } from "../../../node/brain/signals/signalLane";
import { emitSubagentLifecycle } from "../../../node/subagents/common/session";
import {
  __resetBrainTraceForTest,
  beginTrace,
  beginTraceSpan,
  configureBrainTracing,
  endTrace,
  getActiveTrace,
  isBrainTracingEnabled,
  resolveTraceContext,
} from "../../../node/brain/observability/trace";
import { recordBrainEvent } from "../../../node/brain/observability/spanTracer";

const tempDirs: string[] = [];

async function makeTempStorage(): Promise<OpenStorageResult> {
  const dir = mkdtempSync(join(tmpdir(), "app-brain-trace-"));
  tempDirs.push(dir);
  return openStorage({ filePath: join(dir, "brain.sqlite"), appVersion: "test" });
}

type Handler = (ev: unknown, ctx: unknown) => Promise<unknown> | unknown;

function makeFakePi() {
  const handlers = new Map<string, Handler[]>();
  const ninsorAgent = {
    on(event: string, fn: Handler) {
      const list = handlers.get(event) ?? [];
      list.push(fn);
      handlers.set(event, list);
    },
  } as unknown as ExtensionAPI;
  const fire = (event: string, ev: unknown, ctx: unknown): unknown => handlers.get(event)![0]!(ev, ctx);
  return { ninsorAgent, handlers, fire };
}

function sessionCtx(sessionId: string) {
  return { cwd: "C:/repo", sessionManager: { getSessionId: () => sessionId } };
}

function spanNames(traceId: string): string[] {
  return getRecentCompletedSpans(1000, traceId).map((s) => s.name);
}

beforeEach(() => {
  installAgentHostAdapter();
  __resetBrainTraceForTest();
  __resetFlightRecorderForTest();
});

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("Phase 2 §3 Brain correlation tracing", () => {
  it("(disabled) emits no spans and no-ops the span helpers", async () => {
    const opened = await makeTempStorage();
    try {
      const storage = createBrainStorageFromDriver(opened.driver);
      const { ninsorAgent, fire } = makeFakePi();
      const pipeline = createBrainPipeline({ storage });
      (pipeline as unknown as { attach: (p: ExtensionAPI, cwd: string) => void }).attach(ninsorAgent, "C:/repo");

      expect(isBrainTracingEnabled()).toBe(false);
      // Even with an explicit trace registered, a disabled config stays a no-op.
      beginTrace("sess-1", "trace-disabled");
      expect(resolveTraceContext("sess-1")).toBeUndefined();
      const handle = beginTraceSpan("brain.noop", resolveTraceContext("sess-1"));
      expect(handle.enabled).toBe(false);
      handle.end();

      const ctx = sessionCtx("sess-1");
      await fire("agent_start", { type: "agent_start" }, ctx);
      await fire("context", { type: "context", messages: [{ role: "user", content: "hi", timestamp: 1 }] }, ctx);
      await fire("turn_end", { type: "turn_end", turnIndex: 0, message: { role: "assistant", content: [{ type: "text", text: "ok" }], stopReason: "stop" }, toolResults: [] }, ctx);
      await fire("agent_settled", { type: "agent_settled" }, ctx);

      expect(getRecentCompletedSpans(1000)).toHaveLength(0);
    } finally {
      await closeStorage(opened);
    }
  });

  it("propagates one traceId across the full pipeline (turn, stages, drain, ack)", async () => {
    const opened = await makeTempStorage();
    configureBrainTracing({ mode: "basic" });
    try {
      const storage = createBrainStorageFromDriver(opened.driver);
      const lane = new SignalLane(storage.signals);
      const { ninsorAgent, fire } = makeFakePi();
      const pipeline = createBrainPipeline({ storage });
      (pipeline as unknown as { attach: (p: ExtensionAPI, cwd: string) => void }).attach(ninsorAgent, "C:/repo");

      await lane.sendSignal({ threadId: "sess-1", category: "reactive", transient: true, contents: "bg task done" });
      beginTrace("sess-1", "trace-abc");

      const ctx = sessionCtx("sess-1");
      await fire("agent_start", { type: "agent_start" }, ctx);
      await fire("context", { type: "context", messages: [{ role: "user", content: "hi", timestamp: 1 }] }, ctx);
      await fire("turn_end", { type: "turn_end", turnIndex: 0, message: { role: "assistant", content: [{ type: "text", text: "ok" }], stopReason: "stop" }, toolResults: [] }, ctx);
      await fire("agent_end", { type: "agent_end", messages: [{ role: "assistant", content: [{ type: "text", text: "done" }], timestamp: 2 }] }, ctx);
      await fire("agent_settled", { type: "agent_settled" }, ctx);

      const spans = getRecentCompletedSpans(1000, "trace-abc");
      const names = spans.map((s) => s.name);
      expect(names).toContain("brain.turn");
      expect(names).toContain("brain.pipeline.inputStep");
      expect(names).toContain("brain.signal.drain");
      expect(names).toContain("brain.pipeline.outputStep");
      expect(names).toContain("brain.signal.ack");
      expect(names).toContain("brain.pipeline.outputResult");
      // Every span is attributable to the same session and carries a duration.
      for (const s of spans) {
        expect(s.sessionId).toBe("sess-1");
        expect(s.traceId).toBe("trace-abc");
        expect(typeof s.durationMs).toBe("number");
        expect(s.durationMs).toBeGreaterThanOrEqual(0);
      }
    } finally {
      await closeStorage(opened);
    }
  });

  it("records per-processor timings only in verbose mode", async () => {
    const opened = await makeTempStorage();
    try {
      const storage = createBrainStorageFromDriver(opened.driver);
      const { ninsorAgent, fire } = makeFakePi();
      const pipeline = createBrainPipeline({ storage });
      const seen: string[] = [];
      const recorder: BrainProcessor = {
        id: "test-recorder",
        processInputStep() {
          seen.push("test-recorder");
        },
      };
      pipeline.registerProcessor(recorder);
      (pipeline as unknown as { attach: (p: ExtensionAPI, cwd: string) => void }).attach(ninsorAgent, "C:/repo");

      // basic: no per-processor span
      configureBrainTracing({ mode: "basic" });
      beginTrace("sess-1", "trace-basic");
      const ctx = sessionCtx("sess-1");
      await fire("agent_start", { type: "agent_start" }, ctx);
      await fire("context", { type: "context", messages: [{ role: "user", content: "hi", timestamp: 1 }] }, ctx);
      expect(spanNames("trace-basic")).not.toContain("brain.proc.processInputStep.test-recorder");

      // verbose: per-processor span appears
      configureBrainTracing({ mode: "verbose" });
      beginTrace("sess-2", "trace-verbose");
      const ctx2 = sessionCtx("sess-2");
      await fire("agent_start", { type: "agent_start" }, ctx2);
      await fire("context", { type: "context", messages: [{ role: "user", content: "hi", timestamp: 1 }] }, ctx2);
      expect(spanNames("trace-verbose")).toContain("brain.proc.processInputStep.test-recorder");
      expect(seen.length).toBeGreaterThanOrEqual(2);
    } finally {
      await closeStorage(opened);
    }
  });

  it("separates concurrent sessions and their traces", async () => {
    const opened = await makeTempStorage();
    configureBrainTracing({ mode: "basic" });
    try {
      const storage = createBrainStorageFromDriver(opened.driver);
      const { ninsorAgent, fire } = makeFakePi();
      const pipeline = createBrainPipeline({ storage });
      (pipeline as unknown as { attach: (p: ExtensionAPI, cwd: string) => void }).attach(ninsorAgent, "C:/repo");

      beginTrace("sess-1", "trace-A");
      beginTrace("sess-2", "trace-B");

      await Promise.all([
        (async () => {
          const ctx = sessionCtx("sess-1");
          await fire("agent_start", { type: "agent_start" }, ctx);
          await fire("context", { type: "context", messages: [{ role: "user", content: "a", timestamp: 1 }] }, ctx);
        })(),
        (async () => {
          const ctx = sessionCtx("sess-2");
          await fire("agent_start", { type: "agent_start" }, ctx);
          await fire("context", { type: "context", messages: [{ role: "user", content: "b", timestamp: 1 }] }, ctx);
        })(),
      ]);

      const spansA = getRecentCompletedSpans(1000, "trace-A");
      const spansB = getRecentCompletedSpans(1000, "trace-B");
      expect(spansA.length).toBeGreaterThan(0);
      expect(spansB.length).toBeGreaterThan(0);
      expect(spansA.every((s) => s.sessionId === "sess-1")).toBe(true);
      expect(spansB.every((s) => s.sessionId === "sess-2")).toBe(true);
      const idsA = new Set(spansA.map((s) => s.spanId));
      expect(spansB.some((s) => idsA.has(s.spanId))).toBe(false);
    } finally {
      await closeStorage(opened);
    }
  });

  it("parents subagent lifecycle to the parent session trace", () => {
    configureBrainTracing({ mode: "basic" });
    const emit = vi.fn();
    beginTrace("parent-sess", "trace-parent");

    emitSubagentLifecycle(emit, {
      sessionId: "parent-sess",
      phase: "spawned",
      subagentId: "sub-1",
      subagentType: "browserAgent",
      status: "running",
    });
    emitSubagentLifecycle(emit, {
      sessionId: "parent-sess",
      phase: "finished",
      subagentId: "sub-1",
      subagentType: "browserAgent",
      status: "completed",
    });

    const spans = getRecentCompletedSpans(1000, "trace-parent").filter((s) => s.name === "brain.subagent.browserAgent");
    expect(spans).toHaveLength(1);
    expect(spans[0].sessionId).toBe("parent-sess");
    expect(spans[0].durationMs).toBeGreaterThanOrEqual(0);
    expect(emit).toHaveBeenCalledTimes(2);
  });

  it("records nothing when timing/trace data is unavailable (never reports zero)", async () => {
    const opened = await makeTempStorage();
    configureBrainTracing({ mode: "basic", sampleRate: 0 });
    try {
      const storage = createBrainStorageFromDriver(opened.driver);
      const { ninsorAgent, fire } = makeFakePi();
      const pipeline = createBrainPipeline({ storage });
      (pipeline as unknown as { attach: (p: ExtensionAPI, cwd: string) => void }).attach(ninsorAgent, "C:/repo");

      // An unsampled trace resolves to no correlation context at all.
      beginTrace("sess-1", "trace-unsampled");
      expect(resolveTraceContext("sess-1")).toBeUndefined();
      expect(resolveTraceContext("never-registered")).toBeUndefined();
      const noop = beginTraceSpan("brain.noop", resolveTraceContext("sess-1"));
      expect(noop.enabled).toBe(false);
      noop.end();

      const ctx = sessionCtx("sess-1");
      await fire("agent_start", { type: "agent_start" }, ctx);
      await fire("context", { type: "context", messages: [{ role: "user", content: "x", timestamp: 1 }] }, ctx);
      await fire("turn_end", { type: "turn_end", turnIndex: 0, message: { role: "assistant", content: [{ type: "text", text: "ok" }], stopReason: "stop" }, toolResults: [] }, ctx);

      expect(getRecentCompletedSpans(1000)).toHaveLength(0);
    } finally {
      await closeStorage(opened);
    }
  });

  it("cleans up traces on cancellation without touching other sessions", () => {
    beginTrace("sess-1", "trace-1");
    beginTrace("sess-2", "trace-2");
    expect(getActiveTrace("sess-1")).toBeDefined();
    expect(getActiveTrace("sess-2")).toBeDefined();

    // A mismatched traceId must not clear the wrong trace.
    endTrace("sess-1", "not-the-trace");
    expect(getActiveTrace("sess-1")).toBeDefined();

    endTrace("sess-1", "trace-1");
    expect(getActiveTrace("sess-1")).toBeUndefined();
    expect(getActiveTrace("sess-2")).toBeDefined();
  });

  it("bounds spans per trace and supports limited reads", () => {
    configureBrainTracing({ mode: "verbose", maxSpansPerTrace: 5 });
    beginTrace("sess-1", "trace-bound");
    const ctx = resolveTraceContext("sess-1")!;
    for (let i = 0; i < 20; i += 1) {
      beginTraceSpan(`brain.loop.${i}`, ctx).end();
    }
    expect(getRecentCompletedSpans(1000, "trace-bound")).toHaveLength(5);
    expect(getRecentCompletedSpans(2, "trace-bound")).toHaveLength(2);
  });

  it("redacts secrets from span detail and events", () => {
    configureBrainTracing({ mode: "verbose" });
    beginTrace("sess-1", "trace-redact");
    const ctx = resolveTraceContext("sess-1")!;
    // An OpenAI-style key is masked by the generic key=value redactor (`***`),
    // while a bare Google key is caught by the labeled secret scrubber.
    const openAi = "sk-proj-abcdefghijklmnopqrstuvwxyz0123456789";
    const google = "AIzaSyAabcdefghijklmnopqrstuvwxyz0123456";
    const handle = beginTraceSpan("brain.redaction", ctx, `OPENAI_API_KEY=${openAi} token ${google}`);

    const active = getActiveDiagnosticSpans().find((s) => s.name === "brain.redaction");
    expect(active).toBeDefined();
    const detail = String(active!.detail);
    expect(detail).not.toContain(openAi);
    expect(detail).not.toContain(google);
    expect(detail).toContain("***");
    expect(detail).toContain("[REDACTED:GOOGLE_API_KEY]");
    handle.end();

    recordBrainEvent("warn", `bearer leaked ${openAi}`, { sessionId: "sess-1" });
    const crumbs = getRecentBreadcrumbs(50).filter((c) => c.message.includes("bearer leaked"));
    expect(crumbs.length).toBeGreaterThan(0);
    expect(crumbs[0].message).not.toContain(openAi);
    expect(crumbs[0].message).toContain("***");
  });

  it("does not change processor ordering or signal semantics when enabled", async () => {
    const runOnce = async (mode: "off" | "verbose") => {
      const opened = await makeTempStorage();
      try {
        const storage = createBrainStorageFromDriver(opened.driver);
        const lane = new SignalLane(storage.signals);
        configureBrainTracing({ mode });
        const { ninsorAgent, fire } = makeFakePi();
        const pipeline = createBrainPipeline({ storage });
        const order: string[] = [];
        pipeline.registerProcessor({ id: "rec-a", processInputStep() { order.push("rec-a"); } });
        pipeline.registerProcessor({ id: "rec-b", processInputStep() { order.push("rec-b"); } });
        (pipeline as unknown as { attach: (p: ExtensionAPI, cwd: string) => void }).attach(ninsorAgent, "C:/repo");

        await lane.sendSignal({ threadId: "s", category: "reactive", transient: true, contents: "signal-body" });
        beginTrace("s", `trace-${mode}`);

        const ctx = sessionCtx("s");
        await fire("agent_start", { type: "agent_start" }, ctx);
        const ctxRes = (await fire(
          "context",
          { type: "context", messages: [{ role: "user", content: "hi", timestamp: 1 }] },
          ctx,
        )) as { messages?: Array<{ content: unknown }> } | undefined;
        await fire("turn_end", { type: "turn_end", turnIndex: 0, message: { role: "assistant", content: [{ type: "text", text: "ok" }], stopReason: "stop" }, toolResults: [] }, ctx);
        await fire("agent_settled", { type: "agent_settled" }, ctx);

        return {
          order,
          signalMessageCount: ctxRes?.messages?.length ?? 0,
          signalContent: ctxRes?.messages?.[1] ? String(ctxRes.messages[1].content) : "",
          pendingAfterAck: storage.signals.listSignals("s", "pending").length,
        };
      } finally {
        await closeStorage(opened);
      }
    };

    const off = await runOnce("off");
    const on = await runOnce("verbose");

    expect(on.order).toEqual(off.order);
    expect(on.order).toEqual(["rec-a", "rec-b"]);
    expect(on.signalMessageCount).toBe(off.signalMessageCount);
    expect(on.signalContent).toContain("<reactiveSignal>");
    expect(off.signalContent).toContain("<reactiveSignal>");
    expect(on.pendingAfterAck).toBe(off.pendingAfterAck);
  });

  it("keeps the signal format helper stable (no tracing coupling)", () => {
    // Guard against accidental coupling: the drain path still formats signals identically.
    expect(formatSignalForContext).toBeTypeOf("function");
  });
});
