// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createRef } from "react";
import { act, render, renderHook, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { McpEndpointCard } from "@app/ui-shared";
import { ActionButtons } from "../ActionButtons";
import { shouldHideComposerSend, useAdaptiveComposerLayout } from "../../controller/composerAdaptive";

describe("Gemini Adaptive Composer Hysteresis & IPC Endpoint Card", () => {
  it("hides Send button when empty and shows Send when non-empty", () => {
    const emptyRender = render(
      <ActionButtons
        streaming={false}
        apiReady={true}
        text=""
        attachmentCount={0}
        imageCount={0}
        hasSceneTag={false}
        listening={false}
        onSend={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
    expect(shouldHideComposerSend({ streaming: false, text: "", attachmentCount: 0 })).toBe(true);

    emptyRender.rerender(
      <ActionButtons
        streaming={false}
        apiReady={true}
        text="m"
        attachmentCount={0}
        imageCount={0}
        hasSceneTag={false}
        listening={false}
        onSend={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "Send" })).toBeTruthy();
  });

  it("enforces adaptive single-line collision latch and sticky hysteresis until 100% clear", () => {
    const textarea = document.createElement("textarea");
    Object.defineProperty(textarea, "clientWidth", { value: 240, configurable: true });
    Object.defineProperty(textarea, "scrollHeight", { value: 28, configurable: true });
    const container = document.createElement("section");

    const textareaRef = createRef<HTMLTextAreaElement>() as { current: HTMLTextAreaElement | null };
    const containerRef = createRef<HTMLElement>() as { current: HTMLElement | null };
    textareaRef.current = textarea;
    containerRef.current = container;

    // 1. Screenshot 4: empty -> inline unlatched, Send hidden
    const { result, rerender } = renderHook(
      ({ text }: { text: string }) =>
        useAdaptiveComposerLayout({
          text,
          attachmentCount: 0,
          imageCount: 0,
          hasSceneTag: false,
          textareaRef,
          containerRef,
        }),
      { initialProps: { text: "" } },
    );
    expect(result.current.isLayoutLatched).toBe(false);
    expect(result.current.shouldHideSend).toBe(true);

    // 2. Screenshot 1: short single char 'm' -> stays 1-row inline capsule, Send visible
    rerender({ text: "m" });
    expect(result.current.isLayoutLatched).toBe(false);
    expect(result.current.shouldHideSend).toBe(false);

    // 3. Screenshot 2: typing past right controls -> latches to 2-row layout
    rerender({ text: "m".repeat(36) });
    expect(result.current.isLayoutLatched).toBe(true);
    expect(result.current.shouldHideSend).toBe(false);

    // 4. Screenshot 3: backspacing back down to single char 'm' -> stays latched!
    rerender({ text: "m" });
    expect(result.current.isLayoutLatched).toBe(true);
    expect(result.current.shouldHideSend).toBe(false);

    // 5. Screenshot 4: clearing 100% -> unlatches back to 1-row capsule & hides Send!
    rerender({ text: "" });
    expect(result.current.isLayoutLatched).toBe(false);
    expect(result.current.shouldHideSend).toBe(true);
  });

  it("queries Electron IPC mcp:status without calling /api/mcp/capabilities HTTP fetch", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const invokeSpy = vi.fn(async (channel: string) =>
      channel === "mcp:status"
        ? [{ serverName: "github", status: "ready", toolCount: 5 }]
        : [],
    );
    (window as unknown as { app?: { invoke: typeof invokeSpy } }).app = {
      invoke: invokeSpy,
    };

    try {
      await act(async () => {
        render(<McpEndpointCard available={true} />);
      });
      await screen.findByText("github");
      expect(invokeSpy).toHaveBeenCalledWith("mcp:status");
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      delete (window as unknown as { app?: unknown }).app;
      vi.unstubAllGlobals();
    }
  });
});
