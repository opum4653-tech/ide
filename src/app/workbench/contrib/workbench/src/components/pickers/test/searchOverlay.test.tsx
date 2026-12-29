// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { SearchOverlay } from "../SearchOverlay";

const mockSessions = [
  { sessionId: "s-1", title: "Fix sidebar modal layout", cwd: "/repo/ide", updatedAt: 1 },
  { sessionId: "s-2", title: "Configure OpenRouter routing", cwd: "/repo/api", updatedAt: 2 },
];

vi.mock("@app/locale/client", () => ({
  useLocale: () => ({ t: (key: string) => key }),
}));

vi.mock("@/stores/sessionsStore", () => ({
  useSessionsStore: (
    selector: (s: { independent: typeof mockSessions; workspaceSessions: Record<string, typeof mockSessions> }) => unknown,
  ) => selector({ independent: mockSessions, workspaceSessions: {} }),
}));

vi.mock("@app/state/projectsStore", () => ({
  useProjectsStore: (selector: (s: { projects: [] }) => unknown) => selector({ projects: [] }),
}));

vi.mock("@app/contract/ninsorAgentClient", () => ({
  calendarList: vi.fn(async () => []),
  collaborationSnapshot: vi.fn(async () => ({ inbox: [] })),
  sessionSearch: vi.fn(async () => []),
  tasksListForSession: vi.fn(async () => []),
}));

vi.mock("@/lib/files/knowledgeBaseRuntime", () => ({
  searchStoredKnowledge: vi.fn(async () => []),
}));

beforeAll(() => {
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = vi.fn();
  }
  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

afterEach(() => {
  cleanup();
});

describe("SearchOverlay unified QuickInput modal", () => {
  it("renders with the same ModalShell wb-quick-input shell as StartupActionModal", () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    render(<SearchOverlay open onClose={onClose} onSelect={onSelect} />);

    const dialog = screen.getByRole("dialog", { name: "Global Search" });
    expect(dialog.classList.contains("request-modal")).toBe(true);
    expect(dialog.classList.contains("wb-quick-input")).toBe(true);
    expect(dialog.classList.contains("conversation-search-modal")).toBe(false);
    expect(screen.getByTestId("conversation-search-quick-input")).toBeTruthy();

    const input = screen.getByRole("combobox", { name: "Global Search" });
    expect(input.classList.contains("wb-quick-input__box")).toBe(true);

    fireEvent.change(input, { target: { value: "OpenRouter" } });
    expect(screen.queryByText("Fix sidebar modal layout")).toBeNull();
    const matchedItem = screen.getByText("Configure OpenRouter routing").closest("[cmdk-item]")!;
    expect(matchedItem.classList.contains("wb-quick-input__row")).toBe(true);

    fireEvent.click(matchedItem);
    expect(onSelect).toHaveBeenCalledWith("s-2", "/repo/api");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("shows wb-quick-input empty message when no results match", () => {
    render(<SearchOverlay open onClose={vi.fn()} onSelect={vi.fn()} />);

    const input = screen.getByRole("combobox", { name: "Global Search" });
    fireEvent.change(input, { target: { value: "nonexistent-query-xyz" } });
    expect(screen.getByText("No matching workspace content found").classList.contains("wb-quick-input__empty")).toBe(true);
  });
});
