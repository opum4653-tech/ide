// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DropdownMenu } from "../DropdownMenu";

afterEach(() => {
  cleanup();
});

function MenuHarness({ onPick }: { onPick: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <DropdownMenu
      open={open}
      onOpenChange={setOpen}
      onClose={() => setOpen(false)}
      ariaLabel="Panel actions"
      trigger={
        <button type="button" data-testid="menu-trigger">
          Actions
        </button>
      }
    >
      <button type="button" role="menuitem" disabled onClick={() => onPick("disabled")}>
        Disabled Item
      </button>
      <button type="button" role="menuitem" onClick={() => { setOpen(false); onPick("first"); }}>
        First Enabled
      </button>
      <button type="button" role="menuitem" onClick={() => { setOpen(false); onPick("second"); }}>
        Second Enabled
      </button>
      <button type="button" role="menuitem" onClick={() => { setOpen(false); onPick("third"); }}>
        Third Enabled
      </button>
    </DropdownMenu>
  );
}

describe("DropdownMenu accessibility keyboard navigation", () => {
  it("focuses first enabled menuitem on open and supports ArrowDown/ArrowUp/Home/End/Escape", () => {
    const onPick = vi.fn();
    render(<MenuHarness onPick={onPick} />);

    const trigger = screen.getByTestId("menu-trigger");
    fireEvent.click(trigger);

    const first = screen.getByRole("menuitem", { name: "First Enabled" });
    const second = screen.getByRole("menuitem", { name: "Second Enabled" });
    const third = screen.getByRole("menuitem", { name: "Third Enabled" });
    const menu = screen.getByRole("menu", { name: "Panel actions" });

    expect(document.activeElement).toBe(first);

    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(document.activeElement).toBe(second);

    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(document.activeElement).toBe(third);

    // Wraps cleanly to first enabled item (skipping disabled item)
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(document.activeElement).toBe(first);

    // ArrowUp wraps to last enabled item
    fireEvent.keyDown(menu, { key: "ArrowUp" });
    expect(document.activeElement).toBe(third);

    fireEvent.keyDown(menu, { key: "Home" });
    expect(document.activeElement).toBe(first);

    fireEvent.keyDown(menu, { key: "End" });
    expect(document.activeElement).toBe(third);

    // Escape closes menu
    fireEvent.keyDown(menu, { key: "Escape" });
    expect(screen.queryByRole("menu", { name: "Panel actions" })).toBeNull();
  });

  it("activates focused item on click/Enter after opening", () => {
    const onPick = vi.fn();
    render(<MenuHarness onPick={onPick} />);

    fireEvent.click(screen.getByTestId("menu-trigger"));
    const menu = screen.getByRole("menu", { name: "Panel actions" });
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Second Enabled" }));

    fireEvent.click(document.activeElement as HTMLElement);
    expect(onPick).toHaveBeenCalledWith("second");
    expect(screen.queryByRole("menu", { name: "Panel actions" })).toBeNull();
  });
});
