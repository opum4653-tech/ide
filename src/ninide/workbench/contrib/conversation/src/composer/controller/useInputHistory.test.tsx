// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createRef, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createInputHistory } from "@ninide/ui-contract/input-history";
import { useInputHistory } from "./useInputHistory";

let mockSubmitWithCtrlEnter = false;

vi.mock("@ninide/ui-contract/pi-client", () => ({
  getCachedAgentRuntimeConfig: () => ({ submitWithCtrlEnter: mockSubmitWithCtrlEnter }),
}));

describe("useInputHistory submitWithCtrlEnter", () => {
  beforeEach(() => {
    mockSubmitWithCtrlEnter = false;
  });

  it("submits on plain Enter by default and requires Ctrl/Cmd+Enter when submitWithCtrlEnter is true", () => {
    const ref = createRef<HTMLTextAreaElement>();
    const histRef = { current: createInputHistory() };
    const histCursorRef = { current: -1 };
    const draftRef = { current: "" };
    const onSend = vi.fn();

    const { result } = renderHook(() =>
      useInputHistory({
        ref,
        text: "hello",
        cursorPos: 5,
        updateText: vi.fn(),
        slashVisible: false,
        histRef,
        histCursorRef,
        draftRef,
        onSend,
      }),
    );

    const enterEvent = {
      key: "Enter",
      shiftKey: false,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      target: { selectionStart: 5 },
      nativeEvent: { isComposing: false },
      preventDefault: vi.fn(),
    } as unknown as ReactKeyboardEvent<HTMLTextAreaElement>;

    act(() => result.current.onKeyDown(enterEvent));
    expect(onSend).toHaveBeenCalledTimes(1);

    onSend.mockClear();
    mockSubmitWithCtrlEnter = true;

    act(() => result.current.onKeyDown(enterEvent));
    expect(onSend).not.toHaveBeenCalled();

    const ctrlEnterEvent = {
      key: "Enter",
      shiftKey: false,
      ctrlKey: true,
      metaKey: false,
      altKey: false,
      nativeEvent: { isComposing: false },
      preventDefault: vi.fn(),
    } as unknown as ReactKeyboardEvent<HTMLTextAreaElement>;

    act(() => result.current.onKeyDown(ctrlEnterEvent));
    expect(onSend).toHaveBeenCalledTimes(1);
  });
});
