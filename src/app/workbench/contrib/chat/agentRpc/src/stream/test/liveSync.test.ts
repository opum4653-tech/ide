/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { streamReducer, INITIAL_STREAMING_STATE, appendPartFromToolCall, updatePartFromToolCallDelta } from "../streamingMessage";
import { extractClosedMermaidContents, splitStreamingMarkdownBlocks } from "../../../../markdown/src/controller/streamingBlocks";
import { useSessionStore } from "../../../../state/src/controller/sessionStore";

describe("Part 5 live streamReducer tool synchronization", () => {
  it("updates 2nd and 3rd tool calls by toolCallId instead of stopping on the first tool call", () => {
    let state = streamReducer(INITIAL_STREAMING_STATE, { type: "start", id: "msg-1" });
    state = streamReducer(
      state,
      appendPartFromToolCall({
        type: "tool_call",
        toolCallId: "tc-1",
        title: "read",
        kind: "read",
        status: "in_progress",
        rawInput: { path: "a.ts" },
        content: [],
      }),
    );
    state = streamReducer(
      state,
      appendPartFromToolCall({
        type: "tool_call",
        toolCallId: "tc-2",
        title: "grep",
        kind: "grep",
        status: "in_progress",
        rawInput: { query: "foo" },
        content: [],
      }),
    );
    state = streamReducer(
      state,
      updatePartFromToolCallDelta({
        type: "tool_call_update",
        toolCallId: "tc-2",
        update: {
          status: "completed",
          partial: false,
          content: [{ type: "content", content: { type: "text", text: "matched 3 lines" } }],
        },
      }),
    );

    const parts = state.message?.parts ?? [];
    expect(parts).toHaveLength(2);
    const tc1 = parts[0];
    const tc2 = parts[1];
    expect(tc1.kind).toBe("tool_call");
    expect(tc2.kind).toBe("tool_call");
    if (tc1.kind === "tool_call" && tc2.kind === "tool_call") {
      expect(tc1.toolCallId).toBe("tc-1");
      expect(tc1.status).toBe("in_progress");
      expect(tc2.toolCallId).toBe("tc-2");
      expect(tc2.status).toBe("completed");
      expect(tc2.partial).toBe(false);
    }
  });

  it("keeps loose ordered lists contiguous and detects closed mermaid fences during streaming", () => {
    const src = "1. Step one\n\n2. Step two\n\nNew paragraph after list.";
    const blocks = splitStreamingMarkdownBlocks(src);
    expect(blocks).toEqual([
      "1. Step one\n\n2. Step two",
      "New paragraph after list.",
    ]);
    const closed = extractClosedMermaidContents("```mermaid\ngraph TD;\nA-->B;\n```\n\n```mermaid\ngraph TD;\nOpen");
    expect(closed.size).toBe(1);
    expect(closed.has("graph TD;\nA-->B;")).toBe(true);
  });

  it("reconciles foreground and background text_end content cleanly", () => {
    const store = useSessionStore.getState();
    store.reset();
    store.setSession("s-fg");
    store.beginStreamingMessage();
    store.appendStreamingDelta("Alpha");
    store.reconcileStreamingText("Alpha Beta");
    const fgMsg = useSessionStore.getState().messages.find((m) => m.id === useSessionStore.getState().streamingMessageId);
    expect(fgMsg?.parts[0]).toEqual({ kind: "text", text: "Alpha Beta" });

    store.reconcileBackgroundText("s-bg", "Background final chart");
    store.setSession("s-bg");
    const bgMsg = useSessionStore.getState().messages[0];
    expect(bgMsg?.parts[0]).toEqual({ kind: "text", text: "Background final chart" });
    store.reset();
  });
});
