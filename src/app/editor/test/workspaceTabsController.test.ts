// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { beforeEach, describe, expect, it, vi } from "vitest";
import { useWorkspaceTabsStore } from "../workspaceTabsController";

const { invokeMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(async () => "line1\nline2\nline3\nline4\n"),
}));

vi.mock("@app/platform/electronApi", () => ({
  invoke: invokeMock,
}));

describe("workspaceTabsController openFile line-range selection", () => {
  beforeEach(() => {
    invokeMock.mockClear();
    useWorkspaceTabsStore.setState({ tabs: [], activeTabId: null });
  });

  it("stores line, endLine, and increments selectionNonce across repeated range jumps", async () => {
    await useWorkspaceTabsStore.getState().openFile("src/sessionStore.ts", "/repo", 415, 490);
    const first = useWorkspaceTabsStore.getState().tabs[0]!;
    expect(first.line).toBe(415);
    expect(first.endLine).toBe(490);
    expect(typeof first.selectionNonce).toBe("number");
    const firstNonce = first.selectionNonce!;

    await useWorkspaceTabsStore.getState().openFile("src/sessionStore.ts", "/repo", 10, 25);
    const second = useWorkspaceTabsStore.getState().tabs[0]!;
    expect(second.line).toBe(10);
    expect(second.endLine).toBe(25);
    expect(second.selectionNonce).toBeGreaterThan(firstNonce);
  });

  it("opens Markdown files strictly for rendered preview without exposing source-toggle flags", async () => {
    await useWorkspaceTabsStore.getState().openFile("docs/ROADMAP.md", "/repo");
    const previewTab = useWorkspaceTabsStore.getState().tabs[0]!;
    expect(previewTab.language).toBe("markdown");
    expect("viewMode" in previewTab).toBe(false);

    await useWorkspaceTabsStore.getState().openFile("docs/ROADMAP.md", "/repo", 17, 25);
    const jumpedTab = useWorkspaceTabsStore.getState().tabs[0]!;
    expect("viewMode" in jumpedTab).toBe(false);
    expect(jumpedTab.line).toBe(17);
    expect(jumpedTab.endLine).toBe(25);
  });

  it("loads image/media files via shellfs:read-file-base64 as data URLs and blocks saveTab writes", async () => {
    invokeMock.mockResolvedValueOnce("iVBORw0KGgo=");
    await useWorkspaceTabsStore.getState().openFile("shots/screen.png", "/repo");

    expect(invokeMock).toHaveBeenCalledWith("shellfs:read-file-base64", {
      path: "/repo/shots/screen.png",
      cwd: "/repo",
    });
    const imageTab = useWorkspaceTabsStore.getState().tabs[0]!;
    expect(imageTab.content).toBe("data:image/png;base64,iVBORw0KGgo=");

    invokeMock.mockClear();
    const saved = await useWorkspaceTabsStore.getState().saveTab(imageTab.id, "/repo");
    expect(saved).toBe(false);
    expect(invokeMock).not.toHaveBeenCalled();
  });
});
