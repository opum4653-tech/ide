/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { handleSessionEvent, type HandleSessionEventDeps } from "../../../node/agent/sessionEvents";
import {
  clearPendingBrainContinuation,
  finalizeTurnCompletionIfNeeded,
  markPendingBrainContinuation,
} from "../../../node/agent/pendingContinuation";

function createTestDeps() {
  const rendererEvents: Array<{ channel: string; payload: unknown }> = [];
  const deps: HandleSessionEventDeps = {
    state: {
      queueMirror: [],
      eventHandlers: new Set(),
      jobsRegistry: new Map(),
      runningTasks: new Map(),
    },
    context: { emit: () => {} },
    publicQueueItems: () => [],
    captureFileSnapshot: async () => {},
    emitPluginEvent: () => ({ sequence: 1, sessionSequence: 1, eventVersion: 1, timestamp: Date.now() }),
    emitRendererEvent: (channel, payload) => {
      rendererEvents.push({ channel, payload });
    },
    emitNinsorSessionEvent: () => {},
    eventNamespace: (raw) => `pi/${raw}`,
    canonicalEventNamespace: () => null,
  };
  return { deps, rendererEvents };
}

describe("handleSessionEvent (Phase A streaming & completion)", () => {
  it("does not emit pi://complete on intermediate turn_end or agent_end; emits once on agent_settled", () => {
    const { deps, rendererEvents } = createTestDeps();
    const session = { sessionId: "sess-1" } as unknown as Parameters<typeof handleSessionEvent>[1];

    handleSessionEvent(deps, session, { type: "agent_start" });
    handleSessionEvent(deps, session, { type: "turn_start" });
    handleSessionEvent(deps, session, { type: "turn_end", message: { stopReason: "stop" } });
    handleSessionEvent(deps, session, { type: "agent_end", message: { stopReason: "end_turn" } });

    expect(rendererEvents.filter((e) => e.channel === "pi://complete")).toHaveLength(0);

    handleSessionEvent(deps, session, { type: "agent_settled" });

    const completes = rendererEvents.filter((e) => e.channel === "pi://complete");
    expect(completes).toHaveLength(1);
    expect((completes[0]!.payload as { sessionId: string; stopReason: string }).sessionId).toBe("sess-1");
    expect((completes[0]!.payload as { stopReason: string }).stopReason).toBe("end_turn");
  });

  it("forwards tool_execution_update as partial tool_call_update chunk", () => {
    const { deps, rendererEvents } = createTestDeps();
    const session = { sessionId: "sess-2" } as unknown as Parameters<typeof handleSessionEvent>[1];

    handleSessionEvent(deps, session, {
      type: "tool_execution_update",
      toolCallId: "tc-1",
      partialResult: "line 1\nline 2",
    });

    const updates = rendererEvents.filter((e) => e.channel === "pi://update");
    expect(updates).toHaveLength(1);
    expect(updates[0]!.payload).toEqual({
      sessionId: "sess-2",
      type: "tool_call_update",
      toolCallId: "tc-1",
      update: { partial: true, partialResult: "line 1\nline 2" },
    });
  });

  it("clamps oversized tool_execution_update partialResult to a bounded tail", () => {
    const { deps, rendererEvents } = createTestDeps();
    const session = { sessionId: "sess-big" } as unknown as Parameters<typeof handleSessionEvent>[1];
    const huge = `${"A".repeat(40_000)}\nFINAL_TAIL_MARKER`;

    handleSessionEvent(deps, session, {
      type: "tool_execution_update",
      toolCallId: "tc-huge",
      partialResult: huge,
    });

    const updates = rendererEvents.filter((e) => e.channel === "pi://update");
    expect(updates).toHaveLength(1);
    const out = (updates[0]!.payload as { update: { partialResult: string } }).update.partialResult;
    expect(Buffer.byteLength(out, "utf8")).toBeLessThanOrEqual(16 * 1024);
    expect(out).toContain("FINAL_TAIL_MARKER");
  });

  it("extracts stopReason and errorMessage from agent_end event.messages array on agent_settled", () => {
    const { deps, rendererEvents } = createTestDeps();
    const session = { sessionId: "sess-err" } as unknown as Parameters<typeof handleSessionEvent>[1];

    handleSessionEvent(deps, session, { type: "agent_start" });
    handleSessionEvent(deps, session, {
      type: "agent_end",
      messages: [
        { role: "user", content: "hello" },
        { role: "assistant", stopReason: "error", errorMessage: "Upstream connection reset" },
      ],
    } as unknown as Parameters<typeof handleSessionEvent>[2]);
    handleSessionEvent(deps, session, { type: "agent_settled" });

    const completes = rendererEvents.filter((e) => e.channel === "pi://complete");
    expect(completes).toHaveLength(1);
    expect(completes[0]!.payload).toMatchObject({
      sessionId: "sess-err",
      stopReason: "error",
      errorMessage: "Upstream connection reset",
    });
  });

  it("defers pi://complete on retryable agent_end until recovery or agent_settled", () => {
    const { deps, rendererEvents } = createTestDeps();
    const session = { sessionId: "sess-retry" } as unknown as Parameters<typeof handleSessionEvent>[1];

    handleSessionEvent(deps, session, { type: "agent_start" });
    handleSessionEvent(deps, session, {
      type: "message_update",
      assistantMessageEvent: { type: "error", errorMessage: "terminated" },
    } as unknown as Parameters<typeof handleSessionEvent>[2]);
    handleSessionEvent(deps, session, { type: "agent_end", message: { stopReason: "error", errorMessage: "terminated" } });

    expect(rendererEvents.filter((e) => e.channel === "pi://complete")).toHaveLength(0);
    expect(
      rendererEvents.filter((e) => e.channel === "pi://update" && (e.payload as { errorMessage?: string }).errorMessage),
    ).toHaveLength(0);

    handleSessionEvent(deps, session, { type: "auto_retry_start" });
    handleSessionEvent(deps, session, { type: "turn_start" });
    handleSessionEvent(deps, session, { type: "agent_end", message: { stopReason: "stop" } });
    handleSessionEvent(deps, session, { type: "agent_settled" });

    const completes = rendererEvents.filter((e) => e.channel === "pi://complete");
    expect(completes).toHaveLength(1);
    expect((completes[0]!.payload as { stopReason: string }).stopReason).toBe("stop");
  });

  it("emits pi://complete with cached errorMessage on agent_settled when retries are exhausted", () => {
    const { deps, rendererEvents } = createTestDeps();
    const session = { sessionId: "sess-retry-fail" } as unknown as Parameters<typeof handleSessionEvent>[1];

    handleSessionEvent(deps, session, { type: "agent_start" });
    handleSessionEvent(deps, session, {
      type: "agent_end",
      messages: [{ role: "assistant", stopReason: "error", errorMessage: "429 Too Many Requests" }],
    } as unknown as Parameters<typeof handleSessionEvent>[2]);
    expect(rendererEvents.filter((e) => e.channel === "pi://complete")).toHaveLength(0);

    handleSessionEvent(deps, session, { type: "auto_retry_end", success: false, finalError: "429 Too Many Requests" });
    handleSessionEvent(deps, session, { type: "agent_settled" });

    // With auto-retry enabled, the prompt self-healing layer owns final turn-error emission,
    // so SDK auto-retry exhaustion must not flash a premature error card.
    expect(rendererEvents.filter((e) => e.channel === "pi://turn-error")).toHaveLength(0);
    const completes = rendererEvents.filter((e) => e.channel === "pi://complete");
    expect(completes).toHaveLength(1);
    expect(completes[0]!.payload).toMatchObject({
      sessionId: "sess-retry-fail",
      stopReason: "error",
      errorMessage: "429 Too Many Requests",
    });
  });

  it("defers pi://complete on agent_settled when a Brain continuation follow-up is pending", () => {
    const { deps, rendererEvents } = createTestDeps();
    const session = { sessionId: "sess-brain-followup" } as unknown as Parameters<typeof handleSessionEvent>[1];

    handleSessionEvent(deps, session, { type: "agent_start" });
    handleSessionEvent(deps, session, { type: "turn_end", message: { stopReason: "stop" } });
    handleSessionEvent(deps, session, { type: "agent_end", message: { stopReason: "stop" } });

    markPendingBrainContinuation("sess-brain-followup");
    handleSessionEvent(deps, session, { type: "agent_settled" });

    expect(rendererEvents.filter((e) => e.channel === "pi://complete")).toHaveLength(0);

    // Continuation turn starts and settles cleanly with no further Brain follow-up pending
    clearPendingBrainContinuation("sess-brain-followup");
    handleSessionEvent(deps, session, { type: "agent_start" });
    handleSessionEvent(deps, session, { type: "turn_end", message: { stopReason: "stop" } });
    handleSessionEvent(deps, session, { type: "agent_end", message: { stopReason: "stop" } });
    handleSessionEvent(deps, session, { type: "agent_settled" });

    const completes = rendererEvents.filter((e) => e.channel === "pi://complete");
    expect(completes).toHaveLength(1);
    expect((completes[0]!.payload as { stopReason: string }).stopReason).toBe("stop");
  });

  it("finalizeTurnCompletionIfNeeded forces pi://complete when Brain continuation never started a new turn", () => {
    const { deps, rendererEvents } = createTestDeps();
    const emitted: Array<{ channel: string; payload: unknown }> = [];
    const session = { sessionId: "sess-orphan-followup" } as unknown as Parameters<typeof handleSessionEvent>[1];

    handleSessionEvent(deps, session, { type: "agent_start" });
    handleSessionEvent(deps, session, { type: "turn_end", message: { stopReason: "stop" } });
    handleSessionEvent(deps, session, { type: "agent_end", message: { stopReason: "stop" } });

    markPendingBrainContinuation("sess-orphan-followup");
    handleSessionEvent(deps, session, { type: "agent_settled" });
    expect(rendererEvents.filter((e) => e.channel === "pi://complete")).toHaveLength(0);

    const first = finalizeTurnCompletionIfNeeded(session, (channel, payload) => {
      emitted.push({ channel, payload });
    });
    expect(first).toBe(true);
    expect(emitted).toHaveLength(1);
    expect(emitted[0]!.channel).toBe("pi://complete");
    expect(finalizeTurnCompletionIfNeeded(session, (c, p) => emitted.push({ channel: c, payload: p }))).toBe(false);
  });

  it("forwards retry_status start and clear events cleanly for transient failures", () => {
    const { deps, rendererEvents } = createTestDeps();
    const session = { sessionId: "sess-retry-ui" } as unknown as Parameters<typeof handleSessionEvent>[1];

    handleSessionEvent(deps, session, {
      type: "auto_retry_start",
      attempt: 2,
      maxAttempts: 6,
      delayMs: 3000,
      errorMessage: "Model currently unavailable",
    } as unknown as Parameters<typeof handleSessionEvent>[2]);

    const starts = rendererEvents.filter(
      (e) => e.channel === "pi://update" && (e.payload as { type?: string }).type === "retry_status",
    );
    expect(starts).toHaveLength(1);
    expect(starts[0]!.payload).toMatchObject({
      sessionId: "sess-retry-ui",
      type: "retry_status",
      active: true,
      attempt: 2,
      maxAttempts: 6,
      delayMs: 3000,
      reason: "Model currently unavailable",
    });

    handleSessionEvent(deps, session, { type: "turn_start" });
    const cleared = rendererEvents.filter(
      (e) => e.channel === "pi://update" && (e.payload as { type?: string }).type === "retry_status",
    );
    expect(cleared).toHaveLength(2);
    expect(cleared[1]!.payload).toMatchObject({
      sessionId: "sess-retry-ui",
      type: "retry_status",
      active: false,
    });
  });

  it("suppresses redundant message_end content after text_end and forwards server durationMs on pi://complete", () => {
    const { deps, rendererEvents } = createTestDeps();
    const session = { sessionId: "sess-dedupe" } as unknown as Parameters<typeof handleSessionEvent>[1];

    handleSessionEvent(deps, session, { type: "agent_start" });
    handleSessionEvent(deps, session, {
      type: "message_update",
      assistantMessageEvent: { type: "text_end", content: "Hi!", contentIndex: 0 },
    } as unknown as Parameters<typeof handleSessionEvent>[2]);
    handleSessionEvent(deps, session, {
      type: "message_end",
      message: {
        role: "assistant",
        durationMs: 64369,
        content: [{ type: "text", text: "Hi!" }],
      },
    } as unknown as Parameters<typeof handleSessionEvent>[2]);
    handleSessionEvent(deps, session, { type: "agent_end", messages: [] });
    handleSessionEvent(deps, session, { type: "agent_settled", messages: [] });

    const messageEndChunk = rendererEvents.find(
      (e) =>
        e.channel === "pi://update" &&
        (e.payload as { type?: string; content?: Array<{ type?: string }> }).type === "agent_message_chunk" &&
        (e.payload as { content?: Array<{ type?: string }> }).content?.[0]?.type === "message_end",
    );
    expect((messageEndChunk?.payload as { content?: Array<{ content?: string }> }).content?.[0]?.content).toBeUndefined();

    const completed = rendererEvents.find((e) => e.channel === "pi://complete");
    expect(completed?.payload).toMatchObject({
      sessionId: "sess-dedupe",
      durationMs: 64369,
    });
  });

  it("keeps taskManage tool updates strictly on Tasks and does not overwrite Plan state", () => {
    const { deps, rendererEvents } = createTestDeps();
    const session = { sessionId: "sess-todo-only" } as unknown as Parameters<typeof handleSessionEvent>[1];

    handleSessionEvent(deps, session, {
      type: "tool_execution_end",
      toolCallId: "tc-todo",
      toolName: "taskManage",
      isError: false,
      result: {
        details: {
          tasks: [{ id: "1", content: "Inspect manifest.json", status: "in_progress" }],
        },
      },
    } as unknown as Parameters<typeof handleSessionEvent>[2]);

    const planEvents = rendererEvents.filter(
      (e) => e.channel === "pi://update" && (e.payload as { type?: string }).type === "plan",
    );
    expect(planEvents).toHaveLength(0);

    handleSessionEvent(deps, session, {
      type: "tool_execution_end",
      toolCallId: "tc-plan",
      toolName: "planSet",
      isError: false,
      result: {
        details: {
          markdown: "# Implementation Plan\n- [ ] Step one\n",
        },
      },
    } as unknown as Parameters<typeof handleSessionEvent>[2]);

    const afterPlanSet = rendererEvents.filter(
      (e) => e.channel === "pi://update" && (e.payload as { type?: string }).type === "plan",
    );
    expect(afterPlanSet).toHaveLength(1);
  });
});
