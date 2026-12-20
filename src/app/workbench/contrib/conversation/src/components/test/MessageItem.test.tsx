// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useSessionStore, type ChatMessage } from "@app/ui-state/session-store";
import { MessageItem } from "../MessageItem";

vi.mock("@app/ui-workbench", () => ({
  MonacoDiffView: () => null,
  MonacoCodePreview: () => null,
  RendererContributionView: () => null,
  RendererSlotView: () => null,
}));
vi.mock("@app/ui-theme/client", () => ({
  useThemeSnapshot: (selector: (s: { current: () => { id: string; isDark: boolean } }) => unknown) =>
    selector({ current: () => ({ id: "light", isDark: false }) }),
}));

describe("MessageItem turn-final footer guard", () => {
  afterEach(() => {
    cleanup();
    useSessionStore.getState().reset();
  });

  const sampleAssistant: ChatMessage = {
    id: "msg-a1",
    role: "assistant",
    parts: [{ kind: "text", text: "Step finished." }],
    complete: true,
    createdAt: Date.now() - 5000,
    completedAt: Date.now(),
  };

  it("hides rewind, feedback, and timestamp footer for intermediate assistant messages", () => {
    const { container } = render(
      <MessageItem
        message={sampleAssistant}
        streaming={false}
        sessionId="sess-1"
        isTurnFinalAssistant={false}
      />,
    );
    expect(container.querySelector(".msg__footer")).toBeNull();
  });

  it("renders footer on turn-final assistant messages", () => {
    const { container } = render(
      <MessageItem
        message={sampleAssistant}
        streaming={false}
        sessionId="sess-1"
        isTurnFinalAssistant={true}
      />,
    );
    expect(container.querySelector(".msg__footer")).not.toBeNull();
  });

  it("removes stale footer when isTurnFinalAssistant transitions true -> false and never renders Checks needed chip", () => {
    const withCritic = {
      ...sampleAssistant,
      criticVerdict: {
        score: 0.37,
        passed: false,
        reason: "Unverified failure",
        missingChecks: ["Check something"],
        evaluatedAt: Date.now(),
      },
    } as ChatMessage;

    const { container, rerender } = render(
      <MessageItem
        message={withCritic}
        streaming={false}
        sessionId="sess-1"
        isTurnFinalAssistant={true}
      />,
    );
    expect(container.querySelector(".msg__footer")).not.toBeNull();
    expect(container.querySelector("[data-testid='critic-verdict-chip']")).toBeNull();

    rerender(
      <MessageItem
        message={withCritic}
        streaming={false}
        sessionId="sess-1"
        isTurnFinalAssistant={false}
      />,
    );
    expect(container.querySelector(".msg__footer")).toBeNull();
  });

  it("keeps live retry countdown visible even if stream interrupts mid-text", () => {
    useSessionStore.getState().applyPhaseEvent({
      type: "retry_start",
      attempt: 1,
      maxAttempts: 6,
      delayMs: 3000,
      reason: "failed mid stream",
    });

    const partialTextMsg: ChatMessage = {
      id: "msg-mid-retry",
      role: "assistant",
      parts: [{ kind: "text", text: "Partial streamed answer before drop" }],
      complete: false,
      createdAt: Date.now() - 1000,
    };

    const { container } = render(
      <MessageItem
        message={partialTextMsg}
        streaming={true}
        sessionId="sess-1"
      />,
    );
    const loadingRow = container.querySelector("[data-testid='agent-loading-row']");
    expect(loadingRow?.textContent).toContain("Stream interrupted, retrying in");
    expect(loadingRow?.textContent).toContain("(attempt 1/6)");
  });

  it("renders authoritative message.durationMs in footer instead of falling back to 0s", () => {
    const now = Date.now();
    const msgWithDuration: ChatMessage = {
      ...sampleAssistant,
      createdAt: now,
      completedAt: now,
      durationMs: 64369,
    };

    const { container } = render(
      <MessageItem
        message={msgWithDuration}
        streaming={false}
        sessionId="sess-1"
        isTurnFinalAssistant={true}
      />,
    );
    expect(container.querySelector(".msg__footer")?.textContent).toContain("1m 4s");
  });
});
