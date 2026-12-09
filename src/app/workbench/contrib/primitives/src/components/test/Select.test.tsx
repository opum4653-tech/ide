// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Select } from "../Select";

describe("Select primitive", () => {
  it("renders selected option label and selects via rounded listbox menu", () => {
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

    fireEvent.click(trigger);
    const listbox = screen.getByRole("listbox", { name: "Text Size" });
    expect(listbox.className).toContain("app-dropdown");
    expect(listbox.className).toContain("app-select__menu");

    fireEvent.click(screen.getByRole("option", { name: "Large" }));
    expect(onValueChange).toHaveBeenCalledWith("large");
  });

  it("supports keyboard navigation and optgroup headings", () => {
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
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    expect(screen.getByText("Primary")).toBeTruthy();

    const listbox = screen.getByRole("listbox", { name: "Grouped" });
    fireEvent.keyDown(listbox, { key: "ArrowDown" });
    fireEvent.keyDown(listbox, { key: "Enter" });
    expect(onValueChange).toHaveBeenCalledWith("b");
  });

  it("does not open when disabled", () => {
    render(
      <Select
        aria-label="Disabled"
        data-testid="disabled-select"
        disabled
        options={[{ value: "x", label: "Only X" }]}
        value="x"
      />,
    );

    fireEvent.click(screen.getByTestId("disabled-select"));
    expect(screen.queryByRole("listbox")).toBeNull();
  });
});
