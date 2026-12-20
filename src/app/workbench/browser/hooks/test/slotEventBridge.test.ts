/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom

import { beforeEach, describe, expect, it } from "vitest";
import { sessionEntriesToChatMessages } from "@app/ui-contract/pi-client";
import { usePermissionStore } from "@app/ui-state/permission-store";
import { useSessionStore } from "@app/ui-state/session-store";
import { applySlotNormalizedEvent } from "../slotEventBridge";

describe("External slot NormalizedAgentEvent bridge & history retry dedupe", () => {
  beforeEach(() => {
    useSessionStore.getState().reset();
  });

  it("ignores builtin provider events to avoid duplicating pi://update, and renders external provider streams", () => {
    const store = useSessionStore.getState();
    store.setSession("ext-1");
    store.pushOptimisticUser("Inspect workspace");

    expect(
      applySlotNormalizedEvent(
        { type: "textDelta", sessionId: "ext-1", timestamp: 1000, delta: "ignored-builtin" },
        "builtin",
      ),
    ).toBe(false);
    expect(useSessionStore.getState().messages).toHaveLength(1);

    expect(
      applySlotNormalizedEvent(
        { type: "status", sessionId: "ext-1", timestamp: 1001, status: "running" },
        "externalVendor",
      ),
    ).toBe(true);
    applySlotNormalizedEvent(
      { type: "focus", sessionId: "ext-1", timestamp: 1002, focus: "Scanning manifest" },
      "externalVendor",
    );
    applySlotNormalizedEvent(
      { type: "thoughtDelta", sessionId: "ext-1", timestamp: 1003, delta: "Checking files" },
      "externalVendor",
    );
    applySlotNormalizedEvent(
      { type: "toolStart", sessionId: "ext-1", timestamp: 1004, toolCallId: "tc-1", toolName: "read" },
      "externalVendor",
    );
    applySlotNormalizedEvent(
      { type: "toolEnd", sessionId: "ext-1", timestamp: 1005, toolCallId: "tc-1", toolName: "read", isError: false, output: "ok" },
      "externalVendor",
    );
    applySlotNormalizedEvent(
      { type: "textDelta", sessionId: "ext-1", timestamp: 1006, delta: "Clean external output." },
      "externalVendor",
    );
    applySlotNormalizedEvent(
      {
        type: "approvalRequested",
        sessionId: "ext-1",
        timestamp: 1007,
        requestId: "req-ext-1",
        toolName: "bash",
        reason: "Run verify",
        risk: "medium",
      },
      "externalVendor",
    );
    applySlotNormalizedEvent(
      { type: "status", sessionId: "ext-1", timestamp: 1008, status: "finished" },
      "externalVendor",
    );

    const messages = useSessionStore.getState().messages;
    expect(messages).toHaveLength(2);
    expect(messages[1]?.complete).toBe(true);
    expect(messages[1]?.parts.some((p) => p.kind === "text" && p.text.includes("Clean external output."))).toBe(true);
    expect((usePermissionStore.getState().queues["ext-1"] ?? []).some((p) => p.requestId === "req-ext-1")).toBe(true);
  });

  it("deduplicates consecutive identical assistant [thought, text] retry entries when loading session history", () => {
    const projected = sessionEntriesToChatMessages([
      {
        type: "message",
        id: "u1",
        parentId: null,
        timestamp: "2026-12-17T00:00:00Z",
        message: { role: "user", content: [{ type: "text", text: "hi" }] },
      },
      {
        type: "message",
        id: "a1",
        parentId: "u1",
        timestamp: "2026-12-17T00:00:01Z",
        message: {
          role: "assistant",
          content: [
            { type: "thinking", text: "Greeting check" },
            { type: "text", text: "Hi! Ready to help." },
          ],
        },
      },
      {
        type: "message",
        id: "a2",
        parentId: "u1",
        timestamp: "2026-12-17T00:00:02Z",
        message: {
          role: "assistant",
          content: [
            { type: "thinking", text: "Greeting check" },
            { type: "text", text: "Hi! Ready to help." },
          ],
        },
      },
    ]);

    expect(projected.messages).toHaveLength(2);
    expect(projected.messages[1]?.parts).toEqual([
      { kind: "thought", text: "Greeting check" },
      { kind: "text", text: "Hi! Ready to help." },
    ]);
  });
});
