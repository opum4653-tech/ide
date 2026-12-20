// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@app/platform/electron-api";
import { GlobalContextMenu } from "../GlobalContextMenu";

vi.mock("@app/platform/electron-api", () => ({
  invoke: vi.fn(async (channel: string) => {
    if (channel === "clipboard:read-text") return "pasted-snippet";
    return undefined;
  }),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("GlobalContextMenu (VS Code context menu parity)", () => {
  it("preserves editable target focus/selection and runs Copy, Cut, Paste, and Select All on textarea", async () => {
    render(
      <div>
        <textarea aria-label="Prompt composer" defaultValue="hello world" />
        <GlobalContextMenu />
      </div>,
    );

    const textarea = screen.getByLabelText("Prompt composer") as HTMLTextAreaElement;
    textarea.focus();
    textarea.setSelectionRange(6, 11);

    fireEvent.contextMenu(textarea, { clientX: 40, clientY: 50 });

    const menu = screen.getByRole("menu", { name: "Editor actions" });
    expect(menu).toBeTruthy();

    fireEvent.click(screen.getByRole("menuitem", { name: /Cut/i }));
    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith("clipboard:write-text", "world");
    });
    expect(textarea.value).toBe("hello ");

    textarea.focus();
    textarea.setSelectionRange(6, 6);
    fireEvent.contextMenu(textarea, { clientX: 40, clientY: 50 });
    fireEvent.click(screen.getByRole("menuitem", { name: /Paste/i }));
    await waitFor(() => {
      expect(textarea.value).toBe("hello pasted-snippet");
    });

    fireEvent.contextMenu(textarea, { clientX: 40, clientY: 50 });
    fireEvent.click(screen.getByRole("menuitem", { name: /Select All/i }));
    expect(textarea.selectionStart).toBe(0);
    expect(textarea.selectionEnd).toBe(textarea.value.length);
  });

  it("shows clean VS Code read-only actions on chat messages without disabled Undo/Cut/Paste", async () => {
    render(
      <div>
        <div data-msg-id="m-1">Azure OpenAI base URL is required</div>
        <GlobalContextMenu />
      </div>,
    );

    const msgEl = screen.getByText("Azure OpenAI base URL is required");
    Object.defineProperty(msgEl, "innerText", { value: "Azure OpenAI base URL is required", configurable: true });
    fireEvent.contextMenu(msgEl, { clientX: 80, clientY: 90 });

    expect(screen.getByRole("menu", { name: "Context actions" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: /Undo/i })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: /Cut/i })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: /Paste/i })).toBeNull();

    fireEvent.click(screen.getByRole("menuitem", { name: /Copy/i }));
    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith("clipboard:write-text", "Azure OpenAI base URL is required");
    });
  });

  it("keeps menu background non-circular in globals.css and defines menu styling in dropdown.css", () => {
    const repoRoot = process.cwd();
    const globalsCss = readFileSync(resolve(repoRoot, "src/app/workbench/browser/styles/globals.css"), "utf8");
    const dropdownCss = readFileSync(resolve(repoRoot, "src/app/workbench/browser/styles/dropdown.css"), "utf8");

    expect(globalsCss).not.toMatch(/--vscode-menu-background:\s*var\(--wb-menu-bg\)/);
    expect(globalsCss).not.toContain(".global-context-menu");
    expect(dropdownCss).toContain(".global-context-menu");
    expect(dropdownCss).toContain("background-color: var(--wb-menu-bg);");
  });
});
