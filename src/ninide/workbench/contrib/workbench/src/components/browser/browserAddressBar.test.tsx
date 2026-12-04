// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { BrowserTabState } from "../../controller/browserController";
import { BrowserAddressBar } from "./BrowserAddressBar";

function makeTab(overrides: Partial<BrowserTabState> = {}): BrowserTabState {
  return {
    tabId: "tab-1",
    profile: "user",
    title: "Putul Host",
    url: "https://putulhost.com",
    canGoBack: true,
    canGoForward: false,
    loading: false,
    crashed: false,
    isSecure: true,
    zoomFactor: 1,
    active: true,
    updatedAt: 1733270400000,
    ...overrides,
  };
}

describe("BrowserAddressBar Mobile-Chrome header & official scrollable 3-dot menu", () => {
  it("renders Mobile-Chrome controls (Back, Forward, Home, URL pill, Tab count badge, 3-dot menu) without clutter buttons", () => {
    const onBack = vi.fn();
    const onForward = vi.fn();
    const onSelectDrawer = vi.fn();

    render(
      <BrowserAddressBar
        tab={makeTab()}
        tabCount={4}
        input="https://putulhost.com"
        onInputChange={vi.fn()}
        onSubmit={vi.fn()}
        onBack={onBack}
        onForward={onForward}
        onReloadOrStop={vi.fn()}
        onHome={vi.fn()}
        bookmarked={false}
        onToggleBookmark={vi.fn()}
        errorCount={2}
        drawerTab={null}
        onSelectDrawer={onSelectDrawer}
        findOpen={false}
        onToggleFind={vi.fn()}
        emulationOpen={false}
        onToggleEmulation={vi.fn()}
        inspectMode={false}
        onToggleInspectMode={vi.fn()}
        onScreenshot={vi.fn()}
        onToggleDevTools={vi.fn()}
        onRunAudit={vi.fn()}
        detached={false}
        onToggleDetached={vi.fn()}
        onDuplicateTab={vi.fn()}
        onZoom={vi.fn()}
        onNewProfileTab={vi.fn()}
        onSendContextToAi={vi.fn()}
        onOpenExternal={vi.fn()}
      />,
    );

    const backBtn = screen.getByRole("button", { name: "Back" });
    const forwardBtn = screen.getByRole("button", { name: "Forward" });
    const tabsBtn = screen.getByRole("button", { name: "Tabs (4)" });
    const menuBtn = screen.getByRole("button", { name: "Browser menu" });

    expect(backBtn.hasAttribute("disabled")).toBe(false);
    expect(forwardBtn.hasAttribute("disabled")).toBe(true);
    expect(tabsBtn.textContent).toBe("4");
    expect(screen.queryByRole("button", { name: "Toggle developer drawer" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Inspect element picker" })).toBeNull();

    fireEvent.click(backBtn);
    expect(onBack).toHaveBeenCalledTimes(1);

    fireEvent.click(tabsBtn);
    expect(onSelectDrawer).toHaveBeenCalledWith("tabs");

    fireEvent.click(menuBtn);
    const menu = screen.getByRole("menu", { name: "Browser menu" });
    expect(menu.className).toContain("ninide-dropdown--scrollable");
    expect(menu.querySelector(".ninide-dropdown__scrollable")).toBeTruthy();

    const menuItems = Array.from(menu.querySelectorAll('[role="menuitem"]'));
    expect(menuItems.length).toBeGreaterThan(10);
    for (const item of menuItems) {
      expect(item.querySelector(".ninide-dropdown__item-icon svg")).toBeTruthy();
    }
  });
});
