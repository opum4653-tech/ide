// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useChatViewStreaming } from "../useChatViewStreaming";

describe("useChatViewStreaming fractional-DPI tolerance", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("stays pinned when fractional scaling rounds scrollTop within 2px of programmatic scrollHeight", () => {
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => undefined);

    const el = document.createElement("div");
    let currentScrollTop = 0;
    let currentScrollHeight = 1000;
    Object.defineProperty(el, "clientHeight", { configurable: true, value: 400 });
    Object.defineProperty(el, "scrollHeight", {
      configurable: true,
      get: () => currentScrollHeight,
    });
    Object.defineProperty(el, "scrollTop", {
      configurable: true,
      get: () => currentScrollTop,
      set: (v: number) => {
        // Simulate Windows 125% scaling rounding scrollTop down by 1px
        currentScrollTop = Math.floor(v - 1);
      },
    });

    const scrollRef = { current: el };
    const { result, rerender } = renderHook(
      ({ streaming, messages }) =>
        useChatViewStreaming({
          streaming,
          streamingMessageId: streaming ? "msg-1" : null,
          scrollRef,
          messages,
        }),
      { initialProps: { streaming: true, messages: ["a"] } },
    );

    // Programmatic scroll fires a scroll event with <= 2px rounding drift
    el.dispatchEvent(new Event("scroll"));
    currentScrollHeight = 1400;
    rerender({ streaming: true, messages: ["a", "b"] });

    // Streaming should still remain pinned and auto-scroll rather than unpinning
    expect(result.current.pinnedRef.current).toBe(true);

    // Genuine user scroll upward (> 2px away from bottom) unpins immediately
    act(() => {
      currentScrollTop = 200;
      el.dispatchEvent(new Event("scroll"));
    });
    expect(result.current.pinnedRef.current).toBe(false);
  });
});
