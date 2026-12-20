// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ToolCallView } from "@app/ui-state/session-store";
import { ToolSidePanel } from "../ToolSidePanel";
import { resolvePanelLayout, resolvePanelMode } from "../../controller/toolSidePanelLayout";

vi.mock("../conversationSlots", () => ({
  ConversationToolSide: () => null,
  ConversationMarkdown: ({ text }: { text: string }) => <div>{text}</div>,
}));

vi.mock("@app/ui-workbench", () => ({
  ViewSelector: () => null,
  defaultViews: () => [{ id: "artifacts", label: "Artifacts" }],
  ArtifactTabsBar: () => null,
  FileTreeView: () => <div data-testid="mock-file-tree" />,
}));

afterEach(cleanup);

describe("ToolSidePanel narrow & tool-detail behavior", () => {
  it("renders ToolCallDetailBody directly in tool mode even when panel layout is narrow", () => {
    const layout = resolvePanelLayout({
      desiredWidth: 320,
      desiredNavWidth: 200,
      viewportWidth: 900,
      containerWidth: 640,
      pinned: false,
    });
    expect(layout.narrow).toBe(true);
    expect(
      resolvePanelMode({
        narrow: layout.narrow,
        listDetailView: false,
        hasSelection: false,
      }),
    ).toBe("main");

    const tc: ToolCallView = {
      toolCallId: "tc-grep-popup",
      title: "grep",
      kind: "grep",
      status: "completed",
      rawInput: { pattern: "tabUrl", path: "popup.js" },
      content: [{ type: "text", text: "popup.js:6790: const tabUrl = params.get('tabUrl');" }],
    };

    render(
      <ToolSidePanel
        open={true}
        mode="tool"
        toolCall={tc}
        artifacts={[]}
        previewPath={null}
        onClose={vi.fn()}
        onSelectTool={vi.fn()}
        onSelectArtifact={vi.fn()}
        onOpenArtifacts={vi.fn()}
      />,
    );

    expect(screen.getByText("grep")).toBeTruthy();
    expect(screen.getByText(/tabUrl = params\.get/)).toBeTruthy();
  });
});
