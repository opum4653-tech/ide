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
});
