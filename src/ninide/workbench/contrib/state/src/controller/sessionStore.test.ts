/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { useSessionStore } from "./sessionStore";

describe("session history loading", () => {
  it("ignores completion from an inactive session and resets on session change", () => {
    const state = useSessionStore.getState();
    state.setSession("session-a");
    state.setHistoryLoading("session-a", true);

    state.setHistoryLoading("session-b", false);
    expect(useSessionStore.getState().historyLoading).toBe(true);

    state.setSession("session-b");
    expect(useSessionStore.getState().historyLoading).toBe(false);
  });

  it("creates and preserves a single inline TurnErrorCard without banner drift across reload", () => {
    const state = useSessionStore.getState();
    state.setSession("session-err");
    state.pushOptimisticUser("hi");
    state.setStreaming(true);
    state.setError("top-banner-should-clear");

    // Pre-token 402 failure arrives before any assistant chunk started streaming.
    state.abandonStreamingMessage('402: {"message":"insufficient credit"}', {
      message: '402: {"message":"insufficient credit"}',
      code: "billing_error",
    });

    const live = useSessionStore.getState();
    expect(live.error).toBeNull();
    expect(live.messages).toHaveLength(2);
    expect(live.messages[1].role).toBe("assistant");
    expect(live.messages[1].error?.code).toBe("billing_error");

    // Duplicate error notification updates in place without duplicating the card.
    state.abandonStreamingMessage("402", {
      message: '402: {"message":"insufficient credit"}',
      code: "billing_error",
    });
    expect(useSessionStore.getState().messages).toHaveLength(2);

    // Navigating away and back when backend only has the user turn yet keeps the inline card.
    state.loadHistoryMessages("session-err", [
      {
        id: "u1",
        role: "user",
        parts: [{ kind: "text", text: "hi" }],
        complete: true,
      },
    ]);
    const reloaded = useSessionStore.getState();
    expect(reloaded.error).toBeNull();
    expect(reloaded.messages).toHaveLength(2);
    expect(reloaded.messages[1].error?.code).toBe("billing_error");
  });

  it("finalizes lingering in_progress tool calls when finishStreamingMessage runs", () => {
    const state = useSessionStore.getState();
    state.setSession("session-tools-finish");
    state.pushOptimisticUser("run echo");
    const msgId = state.beginStreamingMessage();
    useSessionStore.setState((s) => ({
      messages: s.messages.map((m) =>
        m.id === msgId
          ? {
              ...m,
              parts: [
                ...m.parts,
                {
                  kind: "tool_call" as const,
                  toolCall: {
                    toolCallId: "bash-1",
                    title: "bash",
                    kind: "bash",
                    status: "in_progress",
                    rawInput: { command: "echo hi" },
                    content: [],
                    partial: true,
                  },
                },
              ],
            }
          : m,
      ),
    }));

    state.finishStreamingMessage();
    const finishedMsg = useSessionStore.getState().messages.find((m) => m.id === msgId);
    expect(finishedMsg?.complete).toBe(true);
    const tcPart = finishedMsg?.parts.find((p) => p.kind === "tool_call");
    expect(tcPart && tcPart.kind === "tool_call" ? tcPart.toolCall.status : undefined).toBe("completed");
    expect(tcPart && tcPart.kind === "tool_call" ? tcPart.toolCall.partial : undefined).toBe(false);
  });

  it("preserves concurrent background session streaming while another session is active", () => {
    const store = useSessionStore.getState();
    store.setSession("sess-a");
    store.pushOptimisticUser("task A");
    store.setStreaming(true);
    store.beginStreamingMessage();

    // Switch to a second project chat without losing sess-a's running state
    store.setSession("sess-b");
    expect(useSessionStore.getState().sessionId).toBe("sess-b");
    expect(useSessionStore.getState().streaming).toBe(false);
    expect(useSessionStore.getState().runningSessionIds.has("sess-a")).toBe(true);

    // Background deltas arrive for sess-a while user is viewing sess-b
    useSessionStore.getState().applyBackgroundDelta("sess-a", "working on A");
    useSessionStore.getState().finishBackgroundStreaming("sess-a", { outputTokens: 42 });

    expect(useSessionStore.getState().sessionId).toBe("sess-b");
    expect(useSessionStore.getState().runningSessionIds.has("sess-a")).toBe(false);
    expect(useSessionStore.getState().unreadCompletedSessionIds.has("sess-a")).toBe(true);

    // Switching back to sess-a restores the completed background response and clears unread
    useSessionStore.getState().setSession("sess-a");
    expect(useSessionStore.getState().unreadCompletedSessionIds.has("sess-a")).toBe(false);
    const restoredAssistant = useSessionStore.getState().messages.find((m) => m.role === "assistant");
    expect(restoredAssistant?.complete).toBe(true);
    expect(restoredAssistant?.parts[0]).toEqual({ kind: "text", text: "working on A" });
  });

  it("resets stale streaming and phase state when loading history for an idle session", () => {
    const store = useSessionStore.getState();
    store.setSession("sess-idle");
    store.pushOptimisticUser("old task");
    store.applyPhaseEvent({ type: "thought_delta" });
    expect(useSessionStore.getState().streaming).toBe(true);
    expect(useSessionStore.getState().phase).toEqual({ kind: "thinking" });
    expect(useSessionStore.getState().runningSessionIds.has("sess-idle")).toBe(false);

    store.loadHistoryMessages("sess-idle", [
      { id: "u1", role: "user", parts: [{ kind: "text", text: "old task" }], complete: true },
      { id: "a1", role: "assistant", parts: [{ kind: "text", text: "done" }], complete: true },
    ]);

    const afterHistory = useSessionStore.getState();
    expect(afterHistory.streaming).toBe(false);
    expect(afterHistory.phase).toEqual({ kind: "idle" });
    expect(afterHistory.streamingMessageId).toBeNull();
  });

  it("preserves active streaming state during loadHistoryMessages when runningSessionIds tracks the session", () => {
    const store = useSessionStore.getState();
    store.setSession("sess-live");
    store.pushOptimisticUser("running task");
    store.setStreaming(true);
    expect(useSessionStore.getState().runningSessionIds.has("sess-live")).toBe(true);

    store.loadHistoryMessages("sess-live", [
      { id: "u1", role: "user", parts: [{ kind: "text", text: "running task" }], complete: true },
    ]);

    const afterHistory = useSessionStore.getState();
    expect(afterHistory.streaming).toBe(true);
    expect(afterHistory.runningSessionIds.has("sess-live")).toBe(true);

    store.finishStreamingMessage();
    expect(useSessionStore.getState().streaming).toBe(false);
    expect(useSessionStore.getState().runningSessionIds.has("sess-live")).toBe(false);
  });

  it("clears streaming and runningSessionIds on finishStreamingMessage and abandonStreamingMessage", () => {
    const store = useSessionStore.getState();
    store.setSession("sess-fin");
    store.pushOptimisticUser("first");
    store.setStreaming(true);
    store.beginStreamingMessage();
    expect(useSessionStore.getState().streaming).toBe(true);
    expect(useSessionStore.getState().runningSessionIds.has("sess-fin")).toBe(true);

    store.finishStreamingMessage();
    expect(useSessionStore.getState().streaming).toBe(false);
    expect(useSessionStore.getState().phase).toEqual({ kind: "idle" });
    expect(useSessionStore.getState().runningSessionIds.has("sess-fin")).toBe(false);

    store.setStreaming(true);
    expect(useSessionStore.getState().runningSessionIds.has("sess-fin")).toBe(true);
    store.abandonStreamingMessage("cancelled");
    expect(useSessionStore.getState().streaming).toBe(false);
    expect(useSessionStore.getState().phase).toEqual({ kind: "idle" });
    expect(useSessionStore.getState().runningSessionIds.has("sess-fin")).toBe(false);
  });
});
