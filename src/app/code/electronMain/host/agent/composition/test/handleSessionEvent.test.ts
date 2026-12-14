/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { handleSessionEvent, type HandleSessionEventDeps } from "../handleSessionEvent";
import { clearPendingBrainContinuation, markPendingBrainContinuation } from "../pendingContinuation";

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
    emitPiSessionEvent: () => {},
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

    expect(rendererEvents.filter((e) => e.channel === "pi://turn-error")).toHaveLength(1);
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
});
