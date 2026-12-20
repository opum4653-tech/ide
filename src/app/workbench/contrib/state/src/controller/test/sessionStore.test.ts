/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { MAX_INACTIVE_SESSION_SNAPSHOTS, useSessionStore } from "../sessionStore";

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

  it("keeps reactive sessionSlices updated for visible split panes while another pane is active", () => {
    const store = useSessionStore.getState();
    store.setSession("pane-a");
    store.pushOptimisticUser("prompt A");
    store.setStreaming(true);
    store.beginStreamingMessage();

    // Switch foreground focus to pane-b; pane-a remains live in sessionSlices
    store.setSession("pane-b");
    store.pushOptimisticToSession("pane-a", [{ type: "text", text: "queued turn" }], true);
    store.applyBackgroundDelta("pane-a", "reply A");

    const sliceAfterDelta = useSessionStore.getState().sessionSlices["pane-a"];
    expect(sliceAfterDelta).toBeDefined();
    expect(sliceAfterDelta?.streaming).toBe(true);
    expect(
      sliceAfterDelta?.messages.some(
        (m) => m.role === "assistant" && m.parts.some((p) => p.kind === "text" && p.text.includes("reply A")),
      ),
    ).toBe(true);

    store.finishBackgroundStreaming("pane-a", { outputTokens: 12 });
    const sliceAfterFinish = useSessionStore.getState().sessionSlices["pane-a"];
    expect(sliceAfterFinish?.streaming).toBe(false);
    expect(useSessionStore.getState().sessionId).toBe("pane-b");
  });

  it("handles pre-token errors in abandonBackgroundStreaming and migrates background pending sessions cleanly", () => {
    const store = useSessionStore.getState();
    store.setSession("__pending_p1");
    store.pushOptimisticUser("hello from pane 1");
    store.setStreaming(true);
    store.setPlanProposal("__pending_p1", {
      planId: "prop-1",
      sessionId: "__pending_p1",
      title: "Plan",
      markdown: "# Plan",
      affectedFiles: [],
      steps: [],
      status: "awaiting_approval",
      updatedAt: Date.now(),
    });

    // User immediately clicks pane 2 before migrateSession fires
    store.setSession("pane-2");
    store.migrateSession("__pending_p1", "real-p1");

    const migratedState = useSessionStore.getState();
    expect(migratedState.sessionId).toBe("pane-2");
    expect(migratedState.runningSessionIds.has("real-p1")).toBe(true);
    expect(migratedState.planProposals["real-p1"]?.sessionId).toBe("real-p1");
    expect(migratedState.sessionSlices["real-p1"]?.messages).toHaveLength(1);

    // Pre-token rate limit / turn error hits background real-p1
    migratedState.abandonBackgroundStreaming("real-p1", "rate_limit", {
      message: "429 rate limited",
      code: "rate_limit_error",
    });

    const afterError = useSessionStore.getState();
    expect(afterError.runningSessionIds.has("real-p1")).toBe(false);
    expect(afterError.erroredSessionIds.has("real-p1")).toBe(true);
    const bgMsgs = afterError.sessionSlices["real-p1"]?.messages ?? [];
    expect(bgMsgs).toHaveLength(2);
    expect(bgMsgs[1]?.error?.code).toBe("rate_limit_error");
  });

  it("bounds inactive sessionSnapshots with LRU eviction while preserving foreground, running, and pinned panes", () => {
    const store = useSessionStore.getState();
    store.reset();

    // Pinned open split pane session and running background session must never be evicted.
    store.setSession("pinned-pane-sess");
    store.pushOptimisticUser("pinned idle chat");
    store.setSession("running-bg-sess");
    store.pushOptimisticUser("running bg chat");
    store.setStreaming(true);

    store.setPinnedSnapshotSessions(["pinned-pane-sess", "running-bg-sess"]);

    const totalInactive = MAX_INACTIVE_SESSION_SNAPSHOTS + 10;
    for (let i = 0; i < totalInactive; i++) {
      const id = `inactive-${i}`;
      store.setSession(id);
      store.pushOptimisticUser(`msg-${i}`);
    }
    store.setSession("active-fg-sess");

    const state = useSessionStore.getState();
    expect(state.hasSessionSnapshot("pinned-pane-sess")).toBe(true);
    expect(state.sessionSlices["pinned-pane-sess"]).toBeDefined();
    expect(state.hasSessionSnapshot("running-bg-sess")).toBe(true);
    expect(state.sessionSlices["running-bg-sess"]).toBeDefined();

    // Oldest inactive sessions were evicted; newest inactive sessions remain cached.
    expect(state.hasSessionSnapshot("inactive-0")).toBe(false);
    expect(state.sessionSlices["inactive-0"]).toBeUndefined();
    expect(state.hasSessionSnapshot(`inactive-${totalInactive - 1}`)).toBe(true);
    expect(state.sessionSlices[`inactive-${totalInactive - 1}`]).toBeDefined();

    // Explicit eviction on delete/archive releases snapshot immediately.
    state.evictSessionSnapshot(`inactive-${totalInactive - 1}`);
    expect(useSessionStore.getState().hasSessionSnapshot(`inactive-${totalInactive - 1}`)).toBe(false);
    expect(useSessionStore.getState().sessionSlices[`inactive-${totalInactive - 1}`]).toBeUndefined();
    store.setPinnedSnapshotSessions([]);
  });

  it("reconciles out-of-order thinking_end and text_end in place for foreground and background turns and stores durationMs", () => {
    const store = useSessionStore.getState();
    store.reset();
    store.setSession("fg-order");
    store.pushOptimisticUser("hi");
    store.setStreaming(true);
    store.beginStreamingMessage();
    store.appendStreamingDelta("Internal reasoning", "thought");
    store.appendStreamingDelta("Hi there!", "text");
    // Late thinking_end arrives after text_delta, then text_end + message_end.
    store.reconcileStreamingThought("Internal reasoning");
    store.reconcileStreamingText("Hi there!");
    store.reconcileStreamingText("Hi there!");
    store.finishStreamingMessage({ durationMs: 64369 });

    const fgMsgs = useSessionStore.getState().messages;
    expect(fgMsgs).toHaveLength(2);
    expect(fgMsgs[1]?.parts).toEqual([
      { kind: "thought", text: "Internal reasoning", complete: true },
      { kind: "text", text: "Hi there!" },
    ]);
    expect(fgMsgs[1]?.durationMs).toBe(64369);

    // Distinct blocks separated by a tool call are still appended cleanly.
    store.pushOptimisticUser("next");
    store.setStreaming(true);
    const nextMsgId = store.beginStreamingMessage();
    store.reconcileStreamingThought("First plan");
    useSessionStore.setState((s) => ({
      messages: s.messages.map((m) =>
        m.id === nextMsgId
          ? {
              ...m,
              parts: m.parts.concat({
                kind: "tool_call",
                toolCall: { toolCallId: "tc-1", title: "grep", kind: "search", status: "completed", content: [] },
              }),
            }
          : m,
      ),
    }));
    store.reconcileStreamingThought("Second thought");
    expect(useSessionStore.getState().messages[3]?.parts.filter((p) => p.kind === "thought")).toHaveLength(2);

    // Background session out-of-order reconciliation + durationMs propagation.
    store.setSession("other-active");
    store.reconcileBackgroundThought("bg-order", "BG thought");
    store.reconcileBackgroundText("bg-order", "BG answer");
    store.reconcileBackgroundThought("bg-order", "BG thought");
    store.reconcileBackgroundText("bg-order", "BG answer");
    store.finishBackgroundStreaming("bg-order", { durationMs: 42000 });
    const bgMsg = useSessionStore.getState().sessionSlices["bg-order"]?.messages[0];
    expect(bgMsg?.parts).toEqual([
      { kind: "thought", text: "BG thought", complete: true },
      { kind: "text", text: "BG answer" },
    ]);
    expect(bgMsg?.durationMs).toBe(42000);
  });

  it("resets partial failed-attempt text/thought on retry while keeping prior completed tool_call parts", () => {
    const store = useSessionStore.getState();
    store.reset();
    store.setSession("retry-dedupe");
    store.pushOptimisticUser("hi");
    store.setStreaming(true);
    store.beginStreamingMessage();
    store.appendStreamingDelta("Attempt 1 thought", "thought");
    store.appendStreamingDelta("Hi! Ready to help.", "text");

    // Failed attempt triggers retry -> strips partial thought/text before retry attempt streams
    store.resetStreamingAttemptForRetry("retry-dedupe");
    store.appendStreamingDelta("Attempt 2 thought", "thought");
    store.appendStreamingDelta("Hi! Ready to help.", "text");
    store.finishStreamingMessage();

    const msgs = useSessionStore.getState().messages;
    expect(msgs).toHaveLength(2);
    expect(msgs[1]?.parts).toEqual([
      { kind: "thought", text: "Attempt 2 thought", complete: true },
      { kind: "text", text: "Hi! Ready to help." },
    ]);
  });
});
