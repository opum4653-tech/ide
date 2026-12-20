// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Select } from "../Select";

afterEach(() => {
  cleanup();
});

describe("Select primitive", () => {
  it("renders selected option label and selects via Radix Select listbox menu", async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <Select aria-label="Text Size" data-testid="demo-select" value="default" onValueChange={onValueChange}>
        <option value="compact">Compact</option>
        <option value="default">Default</option>
        <option value="large">Large</option>
      </Select>,
    );

    const trigger = screen.getByTestId("demo-select");
    expect(trigger.getAttribute("role")).toBe("combobox");
    expect(trigger.textContent).toContain("Default");

    await user.click(trigger);
    const listbox = screen.getByRole("listbox", { name: "Text Size" });
    expect(listbox.className).toContain("app-dropdown");
    expect(listbox.className).toContain("app-select__menu");

    await user.click(screen.getByRole("option", { name: "Large" }));
    expect(onValueChange).toHaveBeenCalledWith("large");
  });

  it("supports keyboard navigation and optgroup headings", async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <Select aria-label="Grouped" data-testid="grouped-select" value="a" onValueChange={onValueChange}>
        <optgroup label="Primary">
          <option value="a">Alpha</option>
          <option value="b">Beta</option>
        </optgroup>
      </Select>,
    );

    const trigger = screen.getByTestId("grouped-select");
    trigger.focus();
    await user.keyboard("{ArrowDown}");
    expect(screen.getByText("Primary")).toBeTruthy();

    await user.keyboard("{ArrowDown}{Enter}");
    expect(onValueChange).toHaveBeenCalledWith("b");
  });

  it("handles empty string option values cleanly without throwing", async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <Select aria-label="Empty Opt" data-testid="empty-select" value="a" onValueChange={onValueChange}>
        <option value="">None</option>
        <option value="a">Alpha</option>
      </Select>,
    );

    await user.click(screen.getByTestId("empty-select"));
    await user.click(screen.getByRole("option", { name: "None" }));
    expect(onValueChange).toHaveBeenCalledWith("");
  });

  it("does not open when disabled", async () => {
    const user = userEvent.setup();
    render(
      <Select
        aria-label="Disabled"
        data-testid="disabled-select"
        disabled
        options={[{ value: "x", label: "Only X" }]}
        value="x"
      />,
    );

    await user.click(screen.getByTestId("disabled-select"));
    expect(screen.queryByRole("listbox")).toBeNull();
  });
});
