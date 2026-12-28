// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, fireEvent, render, renderHook, act } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UserBubble } from "../UserBubble";
import { TurnErrorCard } from "../../components/TurnErrorCard";
import { useChatViewRewind } from "../../chatview/controller/useChatViewRewind";

const { mockConfirm, mockRewindExecute, mockRewindPoints } = vi.hoisted(() => ({
  mockConfirm: vi.fn(),
  mockRewindExecute: vi.fn().mockResolvedValue({ ok: true }),
  mockRewindPoints: vi.fn().mockResolvedValue([{ promptIndex: 0, timestamp: 1 }]),
}));

vi.mock("@app/platform/electronApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@app/platform/electronApi")>();
  return {
    ...actual,
    confirm: (...args: unknown[]) => mockConfirm(...args),
  };
});

vi.mock("@app/contract/ninsorAgentClient", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@app/contract/ninsorAgentClient")>();
  return {
    ...actual,
    rewindExecute: (...args: unknown[]) => mockRewindExecute(...args),
    rewindPoints: (...args: unknown[]) => mockRewindPoints(...args),
  };
});

vi.mock("@app/workbench", () => ({
  FilePreview: ({ filename }: { filename: string }) => <div>{filename}</div>,
}));

vi.mock("../../components/Composer", () => ({
  Composer: ({ initialText, onSend }: { initialText?: string; onSend?: (t: string) => void }) => (
    <div data-testid="mock-inline-composer">
      <input defaultValue={initialText} aria-label="Inline edit input" />
      <button type="button" onClick={() => onSend?.("Updated prompt")}>
        Save Edit
      </button>
    </div>
  ),
}));

afterEach(() => {
  cleanup();
});

describe("UserBubble click-to-edit & TurnErrorCard termination flow", () => {
  it("opens inline composer directly when clicking user message card without pencil button, and rewinds via right-side undo icon", () => {
    const resendSpy = vi.fn();
    const rewindSpy = vi.fn();
    const { getByTestId, queryByTestId } = render(
      <UserBubble
        message={{
          id: "u-1",
          role: "user",
          parts: [{ kind: "text", text: "Continue" }],
          complete: true,
        }}
        userDisplayedText="Continue"
        fileParts={[]}
        revisionPager={null}
        onInlineResend={resendSpy}
        rewindPromptIndex={2}
        onRewindTo={rewindSpy}
        copyText={vi.fn()}
      />,
    );

    expect(queryByTestId("user-bubble-edit-btn")).toBeNull();
    fireEvent.click(getByTestId("user-bubble-rewind-btn"));
    expect(rewindSpy).toHaveBeenCalledWith(2);
    expect(queryByTestId("user-bubble-edit")).toBeNull();

    fireEvent.click(getByTestId("user-bubble-display"));
    expect(getByTestId("user-bubble-edit")).toBeTruthy();
  });

  it("shows the user message stop button only while the message card is hovered during streaming", () => {
    const cancelSpy = vi.fn();
    const { container, queryByTestId } = render(
      <UserBubble
        message={{
          id: "u-stop",
          role: "user",
          parts: [{ kind: "text", text: "Working" }],
          complete: false,
        }}
        userDisplayedText="Working"
        fileParts={[]}
        revisionPager={null}
        showStop
        onCancel={cancelSpy}
        copyText={vi.fn()}
      />,
    );

    expect(queryByTestId("user-bubble-stop-btn")).toBeNull();
    fireEvent.mouseEnter(container.querySelector(".msg--user")!);
    const stopBtn = queryByTestId("user-bubble-stop-btn");
    expect(stopBtn).toBeTruthy();
    fireEvent.click(stopBtn!);
    expect(cancelSpy).toHaveBeenCalledTimes(1);
    fireEvent.mouseLeave(container.querySelector(".msg--user")!);
    expect(queryByTestId("user-bubble-stop-btn")).toBeNull();
  });

  it("renders Antigravity-style Agent terminated due to error card with Dismiss, Copy debug info, and Retry", () => {
    const retrySpy = vi.fn();
    const dismissSpy = vi.fn();
    const toastSpy = vi.fn();
    const writeTextSpy = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextSpy },
      configurable: true,
    });

    const { getByTestId, queryByTestId, getByText } = render(
      <TurnErrorCard
        error={{
          code: "provider_error",
          message: "Our servers are experiencing high traffic right now, please try again shortly.",
        }}
        onRetry={retrySpy}
        onDismiss={dismissSpy}
        onToast={toastSpy}
      />,
    );

    expect(getByText("Agent terminated due to error")).toBeTruthy();
    expect(getByTestId("turn-error-line-toggle").textContent).toContain("Our servers are experiencing high traffic");

    fireEvent.click(getByTestId("turn-error-line-toggle"));
    expect(getByTestId("turn-error-details")).toBeTruthy();

    fireEvent.click(getByTestId("turn-error-copy"));
    expect(writeTextSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(getByTestId("turn-error-retry"));
    expect(retrySpy).toHaveBeenCalledTimes(1);

    fireEvent.click(getByTestId("turn-error-dismiss"));
    expect(dismissSpy).toHaveBeenCalledTimes(1);
    expect(queryByTestId("turn-error-card")).toBeNull();
  });

  it("prompts via official confirm dialog before rewinding and resending via hover rewind icon", async () => {
    mockConfirm.mockReset();
    mockRewindExecute.mockClear();
    const onSend = vi.fn();
    const onRewound = vi.fn();

    const { result } = renderHook(() =>
      useChatViewRewind({
        sessionId: "sess-rw-1",
        streaming: false,
        readOnlySubagent: false,
        messages: [
          { id: "u-0", role: "user", parts: [{ kind: "text", text: "Analyze project" }], complete: true },
        ],
        onSend,
        onRewound,
      }),
    );

    mockConfirm.mockResolvedValueOnce(false);
    await act(async () => {
      await result.current.handleRewindTo(0);
    });
    expect(mockConfirm).toHaveBeenCalledTimes(1);
    expect(mockRewindExecute).not.toHaveBeenCalled();
    expect(onSend).not.toHaveBeenCalled();

    mockConfirm.mockResolvedValueOnce(true);
    await act(async () => {
      await result.current.handleRewindTo(0);
    });
    expect(mockConfirm).toHaveBeenCalledTimes(2);
    expect(mockRewindExecute).toHaveBeenCalledWith("sess-rw-1", 0, "conversation", true);
    expect(onRewound).toHaveBeenCalledTimes(1);
    expect(onSend).toHaveBeenCalledWith("Analyze project");
  });
});
