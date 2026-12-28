// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatViewEmptyState } from "../ChatViewEmptyState";

describe("ChatViewEmptyState", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders workspace-aware starter actions when onSelectPrompt is provided", () => {
    const onSelectPrompt = vi.fn();
    render(
      <ChatViewEmptyState
        cwd="C:\\Users\\Sajala\\Downloads\\website"
        onSelectPrompt={onSelectPrompt}
      />,
    );

    const starter = screen.getByRole("button", {
      name: /Summarize website architecture and entry points/i,
    });
    fireEvent.click(starter);
    expect(onSelectPrompt).toHaveBeenCalledTimes(1);
    expect(onSelectPrompt.mock.calls[0]?.[0]).toContain("website");
    expect(screen.getByText(/reference files/i)).toBeTruthy();
  });

  it("omits interactive starter prompts when read-only (no onSelectPrompt)", () => {
    render(<ChatViewEmptyState cwd="/tmp/demo" />);
    expect(screen.queryByRole("list", { name: "Starter prompts" })).toBeNull();
    expect(screen.getByText("What would you like to work on?")).toBeTruthy();
  });
});
