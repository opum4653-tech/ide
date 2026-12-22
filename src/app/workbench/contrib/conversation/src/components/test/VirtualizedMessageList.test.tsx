/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom

import { createRef } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "@app/ui-state/session-store";
import type { TimelineNode } from "@/lib/ui/timelineUtils";
import { TurnMinimap, MAX_MINIMAP_TURNS } from "../../chatview/components/TurnMinimap";
import {
  VIRTUAL_THRESHOLD,
  VirtualizedMessageList,
  shouldUseVirtualList,
} from "../VirtualizedMessageList";

describe("VirtualizedMessageList and TurnMinimap scalability", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("enables virtualization at VIRTUAL_THRESHOLD and unobserves unmounted rows", () => {
    expect(VIRTUAL_THRESHOLD).toBe(20);
    expect(shouldUseVirtualList(19)).toBe(false);
    expect(shouldUseVirtualList(20)).toBe(true);

    const observed = new Set<Element>();
    const unobserved = new Set<Element>();
    const MockResizeObserver = vi.fn().mockImplementation((cb: ResizeObserverCallback) => ({
      observe: (el: Element) => {
        observed.add(el);
        if (el instanceof HTMLElement && el.dataset.scrollHost === "true") {
          cb(
            [{ target: el, contentRect: { width: 600, height: 600 } as DOMRectReadOnly } as unknown as ResizeObserverEntry],
            {} as ResizeObserver,
          );
        }
      },
      unobserve: (el: Element) => {
        observed.delete(el);
        unobserved.add(el);
      },
      disconnect: () => observed.clear(),
    }));
    vi.stubGlobal("ResizeObserver", MockResizeObserver);

    const makeTimeline = (count: number, prefix: string): TimelineNode[] =>
      Array.from({ length: count }, (_, i) => ({
        kind: "message" as const,
        index: i,
        message: {
          id: `${prefix}-${i}`,
          role: i % 2 === 0 ? "user" : "assistant",
          parts: [{ kind: "text", text: `line ${i}` }],
          complete: true,
        },
      }));

    const scrollEl = document.createElement("div");
    scrollEl.dataset.scrollHost = "true";
    Object.defineProperty(scrollEl, "clientHeight", { value: 600, configurable: true });
    Object.defineProperty(scrollEl, "clientWidth", { value: 600, configurable: true });
    Object.defineProperty(scrollEl, "offsetHeight", { value: 600, configurable: true });
    Object.defineProperty(scrollEl, "offsetWidth", { value: 600, configurable: true });
    Object.defineProperty(scrollEl, "scrollHeight", { value: 2400, configurable: true });
    scrollEl.getBoundingClientRect = () => ({ width: 600, height: 600, top: 0, left: 0, bottom: 600, right: 600, x: 0, y: 0, toJSON: () => ({}) });
    const scrollRef = { current: scrollEl } as React.RefObject<HTMLElement>;

    const { container, rerender, unmount } = render(
      <VirtualizedMessageList
        timeline={makeTimeline(40, "batch-a")}
        scrollRef={scrollRef}
        renderItem={({ node }) => (
          <div data-msg-id={node.kind === "message" ? node.message.id : node.key}>
            {node.kind === "message" ? node.message.id : node.label}
          </div>
        )}
      />,
    );

    const rowCount = container.querySelectorAll("[data-index]").length;
    expect(rowCount).toBeGreaterThan(0);
    const initialObserved = observed.size;
    expect(initialObserved).toBeGreaterThan(1);

    // Replace timeline rows so all initial virtual rows unmount and trigger unobserve
    rerender(
      <VirtualizedMessageList
        timeline={makeTimeline(5, "batch-b")}
        scrollRef={scrollRef}
        renderItem={({ node }) => (
          <div data-msg-id={node.kind === "message" ? node.message.id : node.key}>
            {node.kind === "message" ? node.message.id : node.label}
          </div>
        )}
      />,
    );

    expect(unobserved.size).toBeGreaterThan(0);
    unmount();
    expect(observed.size).toBe(0);
  });

  it("caps TurnMinimap rendered buttons at MAX_MINIMAP_TURNS for long sessions", () => {
    const messages: ChatMessage[] = Array.from({ length: 80 }, (_, i) => ({
      id: `turn-${i}`,
      role: "user",
      parts: [{ kind: "text", text: `Prompt ${i}` }],
      complete: true,
    }));

    const scrollRef = createRef<HTMLDivElement>();
    render(<TurnMinimap messages={messages} scrollRef={scrollRef} />);

    const nav = screen.getByRole("navigation", { name: "Conversation turn navigation" });
    const dots = nav.querySelectorAll("button.chatview__minimap-dot");
    expect(dots.length).toBe(MAX_MINIMAP_TURNS);
    expect(dots[dots.length - 1]?.getAttribute("aria-label")).toContain("Jump to message 80");
  });

  it("shows all prompts in one shared dropdown when a minimap marker is hovered", () => {
    const messages: ChatMessage[] = Array.from({ length: 80 }, (_, i) => ({
      id: `turn-${i}`,
      role: "user",
      parts: [{ kind: "text", text: `Prompt ${i}` }],
      complete: true,
    }));
    const onJumpToTurn = vi.fn();
    const sessionTitle = "Ninsor — Rounded Chat Workspace UI Refinement";

    render(
      <TurnMinimap
        messages={messages}
        scrollRef={createRef<HTMLDivElement>()}
        onJumpToTurn={onJumpToTurn}
        sessionTitle={sessionTitle}
      />,
    );

    fireEvent.mouseEnter(screen.getByRole("button", { name: /Jump to message 57/ }));

    const menu = screen.getByRole("menu", { name: "Conversation history" });
    expect(menu.getAttribute("data-side")).toBe("right");
    expect(menu.querySelectorAll('[role="menuitem"]')).toHaveLength(80);
    expect(screen.getByText(sessionTitle).getAttribute("title")).toBe(sessionTitle);
    expect(screen.getByRole("menuitem", { name: /Prompt 0/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitem", { name: /Prompt 79/ }));
    expect(onJumpToTurn).toHaveBeenCalledWith("turn-79", 79);
  });
});
