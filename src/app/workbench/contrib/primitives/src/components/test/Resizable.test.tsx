/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Resizable } from "../Resizable";

describe("Resizable collapsible sidebar behavior", () => {
  beforeEach(() => {
    window.localStorage.clear();
    Object.defineProperty(window, "innerWidth", { value: 1280, configurable: true, writable: true });
  });

  afterEach(() => {
    cleanup();
  });

  it("uses compact default width and snaps collapsed when dragged past threshold toward left edge", () => {
    const onCollapse = vi.fn();
    const { container } = render(
      <Resizable
        edge="right"
        min={190}
        max={420}
        defaultWidth={240}
        storageKey="app.sidebar.panelWidth"
        collapsible
        snapThreshold={115}
        onCollapse={onCollapse}
        handleLabel="Drag to resize sidebar"
      >
        <div>Sidebar Content</div>
      </Resizable>,
    );

    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.style.width).toBe("240px");

    const separator = screen.getByRole("separator", { name: /Drag to resize sidebar/i });
    fireEvent.pointerDown(separator, { clientX: 240, pointerId: 1 });

    // Resizing slightly below defaultWidth stays open above min
    fireEvent.pointerMove(separator, { clientX: 205, pointerId: 1 });
    expect(wrapper.style.width).toBe("205px");
    expect(onCollapse).not.toHaveBeenCalled();

    // Dragging below snapThreshold (240 + (-130) = 110 <= 115) collapses like VS Code
    fireEvent.pointerMove(separator, { clientX: 110, pointerId: 1 });
    expect(onCollapse).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem("app.sidebar.panelWidth")).toBe("240");
  });
});
