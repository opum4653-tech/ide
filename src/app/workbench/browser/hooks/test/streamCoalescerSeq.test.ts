/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearSessionTurnCancelled, markSessionTurnCancelled, useSessionStore } from "@app/state/sessionStore";
import { buildNinsorEventHandlers } from "../agentEventHandlers";
import { applyStreamBatch } from "../agentStreamCoalescer";

describe("applyStreamBatch stale sessionSequence guard & cross-session isolation", () => {
  beforeEach(() => {
    useSessionStore.getState().reset();
  });

  it("ignores stale background pi://update chunks whose sessionSequence precedes completed turn without re-marking session running", () => {
    useSessionStore.getState().setSession("sess-fg");
    useSessionStore.getState().pushOptimisticToSession("sess-bg", [{ type: "text", text: "Hi" }], true);
    useSessionStore.getState().applyBackgroundDelta("sess-bg", "Hello", "text");
    useSessionStore.getState().finishBackgroundStreaming("sess-bg");

    expect(useSessionStore.getState().runningSessionIds.has("sess-bg")).toBe(false);

    const completedTurnSeqBySessionRef = { current: new Map<string, number>([["sess-bg", 10]]) };
    const ctx = {
      streamDebug: false,
      textShapeRef: { current: null },
      thoughtShapeRef: { current: null },
      resetStreamingWatchdog: vi.fn(),
      completedTurnSeqBySessionRef,
    };

    // Delayed MessagePort chunk from sequence 9 arriving after pi://complete (sequence 10)
    applyStreamBatch(
      [
        {
          __sessionId: "sess-bg",
          sessionId: "sess-bg",
          sessionSequence: 9,
          type: "agent_message_chunk",
          content: [{ type: "text_delta", text: " late-tail" }],
        } as never,
      ],
      ctx,
    );

    expect(useSessionStore.getState().runningSessionIds.has("sess-bg")).toBe(false);

    // Subsequent turn emits sessionSequence 11 -> clears guard and streams normally
    applyStreamBatch(
      [
        {
          __sessionId: "sess-bg",
          sessionId: "sess-bg",
          sessionSequence: 11,
          type: "agent_message_chunk",
          content: [{ type: "text_delta", text: "next-turn" }],
        } as never,
      ],
      ctx,
    );

    expect(completedTurnSeqBySessionRef.current.has("sess-bg")).toBe(false);
    expect(useSessionStore.getState().runningSessionIds.has("sess-bg")).toBe(true);
  });

  it("isolates streaming chunks and error states strictly per sessionId without mutating sibling sessions", () => {
    useSessionStore.getState().setSession("sess-a");
    useSessionStore.getState().pushOptimisticUser("Prompt A");
    useSessionStore.getState().setStreaming(true);

    useSessionStore.getState().pushOptimisticToSession("sess-b", [{ type: "text", text: "Prompt B" }], true);
    useSessionStore.getState().pushOptimisticToSession("sess-c", [{ type: "text", text: "Prompt C" }], true);

    const completedTurnSeqBySessionRef = { current: new Map<string, number>() };
    const ctx = {
      streamDebug: false,
      textShapeRef: { current: null },
      thoughtShapeRef: { current: null },
      resetStreamingWatchdog: vi.fn(),
      completedTurnSeqBySessionRef,
    };

    applyStreamBatch(
      [
        {
          __sessionId: "sess-a",
          sessionId: "sess-a",
          sessionSequence: 1,
          type: "agent_message_chunk",
          content: [{ type: "text_delta", text: "OUT_A" }],
        } as never,
        {
          __sessionId: "sess-b",
          sessionId: "sess-b",
          sessionSequence: 1,
          type: "agent_message_chunk",
          content: [{ type: "text_delta", text: "OUT_B" }],
        } as never,
        {
          __sessionId: "sess-c",
          sessionId: "sess-c",
          sessionSequence: 1,
          type: "usage_update",
          errorMessage: "429 Too Many Requests",
        } as never,
      ],
      ctx,
    );

    // Wait for foreground rAF delta buffer flush (or finalize foreground message) before reading st.messages
    useSessionStore.getState().finishStreamingMessage();
    const st = useSessionStore.getState();
    const textA = st.messages.map((m) => m.parts.map((p) => ("text" in p ? p.text : "")).join("")).join(" ");
    const textB = (st.sessionSlices["sess-b"]?.messages ?? [])
      .map((m) => m.parts.map((p) => ("text" in p ? p.text : "")).join(""))
      .join(" ");
    expect(textA).toContain("OUT_A");
    expect(textA).not.toContain("OUT_B");
    expect(textB).toContain("OUT_B");
    expect(textB).not.toContain("OUT_A");

    expect(st.runningSessionIds.has("sess-b")).toBe(true);
    expect(st.runningSessionIds.has("sess-c")).toBe(false);
    expect(st.erroredSessionIds.has("sess-c")).toBe(true);
    expect(st.erroredSessionIds.has("sess-b")).toBe(false);
  });

  it("caps completedTurnSeqBySessionRef at 512 entries via buildNinsorEventHandlers onComplete/onTurnError", () => {
    const completedTurnSeqBySessionRef = { current: new Map<string, number>() };
    const noop = vi.fn();
    const handlers = buildNinsorEventHandlers({
      streamDebug: false,
      appLogger: { info: noop, warn: noop, error: noop },
      updateCoalescerRef: { current: null },
      clearStreamingWatchdog: noop,
      abortedRef: { current: false },
      textShapeRef: { current: null },
      thoughtShapeRef: { current: null },
      currentModelIdRef: { current: undefined },
      refreshModelsRef: { current: async () => {} },
      handleAgentDiedRef: { current: noop },
      extensionTextBySessionRef: { current: {} },
      completedTurnSeqBySessionRef,
      setToastRef: { current: noop },
      setTrustRequest: noop,
      setTaskRefreshSignal: noop,
      setExtensionTextBySession: noop,
      setExtensionText: noop,
      setExtensionTextNonce: noop,
      setExtensionUiBySession: noop,
      setWorkspaces: noop,
      setTheme: noop,
    });

    for (let i = 1; i <= 520; i++) {
      (handlers.onComplete as (p: unknown) => void)?.({
        sessionId: `sess-${i}`,
        stopReason: "end_turn",
        sessionSequence: i,
      });
    }
    (handlers.onTurnError as (p: unknown) => void)?.({
      sessionId: "sess-err",
      kind: "rate_limit",
      detail: "429",
      sessionSequence: 600,
    });

    expect(completedTurnSeqBySessionRef.current.size).toBe(512);
    expect(completedTurnSeqBySessionRef.current.has("sess-1")).toBe(false);
    expect(completedTurnSeqBySessionRef.current.get("sess-520")).toBe(520);
    expect(completedTurnSeqBySessionRef.current.get("sess-err")).toBe(600);
  });

  it("drops trailing MessagePort chunks after markSessionTurnCancelled without spawning a zombie running bubble", () => {
    useSessionStore.getState().setSession("sess-cancel");
    useSessionStore.getState().pushOptimisticUser("Cancel me");
    useSessionStore.getState().setStreaming(true);
    useSessionStore.getState().beginStreamingMessage();
    useSessionStore.getState().appendStreamingDelta("PARTIAL", "text");
    useSessionStore.getState().abandonStreamingMessage("Cancelled by user");
    useSessionStore.getState().setStreaming(false);
    markSessionTurnCancelled("sess-cancel");

    const ctx = {
      streamDebug: false,
      textShapeRef: { current: null },
      thoughtShapeRef: { current: null },
      resetStreamingWatchdog: vi.fn(),
    };

    applyStreamBatch(
      [
        {
          __sessionId: "sess-cancel",
          sessionId: "sess-cancel",
          sessionSequence: 5,
          type: "agent_message_chunk",
          content: [{ type: "message_end", content: "PARTIAL_FULL" }],
        } as never,
      ],
      ctx,
    );

    const st = useSessionStore.getState();
    expect(st.streaming).toBe(false);
    expect(st.streamingMessageId).toBeNull();
    expect(st.runningSessionIds.has("sess-cancel")).toBe(false);
    clearSessionTurnCancelled("sess-cancel");
  });

  it("applies retry_status phase transitions and reconciles thinking_end content across active and background sessions", () => {
    useSessionStore.getState().setSession("sess-active");
    useSessionStore.getState().pushOptimisticUser("Analyze");
    const ctx = {
      streamDebug: false,
      textShapeRef: { current: null },
      thoughtShapeRef: { current: null },
      resetStreamingWatchdog: vi.fn(),
    };

    applyStreamBatch(
      [
        {
          __sessionId: "sess-active",
          sessionId: "sess-active",
          type: "agent_thought_chunk",
          content: [{ type: "thinking_start" }, { type: "thinking_end", content: "Reconciled thought body" }],
        } as never,
        {
          __sessionId: "sess-active",
          sessionId: "sess-active",
          type: "retry_status",
          active: true,
          attempt: 1,
          maxAttempts: 6,
          delayMs: 2500,
          reason: "failed mid stream",
        } as never,
      ],
      ctx,
    );

    const activeState = useSessionStore.getState();
    const lastAssistant = activeState.messages.find((m) => m.role === "assistant");
    expect(lastAssistant?.parts.some((p) => p.kind === "thought" && p.text === "Reconciled thought body")).toBe(true);
    expect(activeState.phase.kind).toBe("retrying");

    applyStreamBatch(
      [
        {
          __sessionId: "sess-active",
          sessionId: "sess-active",
          type: "retry_status",
          active: false,
        } as never,
      ],
      ctx,
    );
    expect(useSessionStore.getState().phase.kind).toBe("working");
  });

  it("does not duplicate thought or text parts when thinking_end arrives after text_delta", () => {
    useSessionStore.getState().setSession("sess-order");
    useSessionStore.getState().pushOptimisticUser("hi");
    useSessionStore.getState().setStreaming(true);

    const ctx = {
      streamDebug: false,
      textShapeRef: { current: null },
      thoughtShapeRef: { current: null },
      resetStreamingWatchdog: vi.fn(),
    };

    applyStreamBatch(
      [
        { __sessionId: "sess-order", sessionId: "sess-order", type: "agent_thought_chunk", content: [{ type: "thinking_start" }, { type: "thinking_delta", text: "Quick think" }] } as never,
        { __sessionId: "sess-order", sessionId: "sess-order", type: "agent_message_chunk", content: [{ type: "text_start" }, { type: "text_delta", text: "Hello!" }] } as never,
        { __sessionId: "sess-order", sessionId: "sess-order", type: "agent_thought_chunk", content: [{ type: "thinking_end", content: "Quick think" }] } as never,
        { __sessionId: "sess-order", sessionId: "sess-order", type: "agent_message_chunk", content: [{ type: "text_end", content: "Hello!" }] } as never,
        { __sessionId: "sess-order", sessionId: "sess-order", type: "agent_message_chunk", content: [{ type: "message_end", content: "Hello!" }] } as never,
      ],
      ctx,
    );

    const assistant = useSessionStore.getState().messages.find((m) => m.role === "assistant");
    expect(assistant?.parts).toEqual([
      { kind: "thought", text: "Quick think", complete: true },
      { kind: "text", text: "Hello!" },
    ]);
  });
});
