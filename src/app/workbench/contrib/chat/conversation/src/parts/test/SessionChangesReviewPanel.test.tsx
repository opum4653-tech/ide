// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "@app/state/sessionStore";
import { useFileReviewStore } from "@app/state/fileReviewStore";
import { FileChangesComposerBar } from "../FileChangesComposerBar";
import { SessionChangesReviewPanel } from "../SessionChangesReviewPanel";

const mockNinsorClient = vi.hoisted(() => ({
  getEditorDiffData: vi.fn(async (path: string) => ({
    path,
    before: path.includes("first") ? "" : "old line\n",
    after: path.includes("first") ? "new file content\n" : "new line\n",
    hasBaseline: true,
  })),
  getGitFileDiffContent: vi.fn(async () => null),
  sessionKeepFile: vi.fn(async () => ({ ok: true, cleared: 1 })),
  sessionUndoFile: vi.fn(async () => ({ ok: true, restored: true, deleted: false })),
  sessionFileDecisions: vi.fn(async () => ({ decisions: [], snapshotPaths: [] })),
}));

vi.mock("@app/contract/ninsorAgentClient", () => ({
  getEditorDiffData: mockNinsorClient.getEditorDiffData,
  getGitFileDiffContent: mockNinsorClient.getGitFileDiffContent,
  sessionKeepFile: mockNinsorClient.sessionKeepFile,
  sessionUndoFile: mockNinsorClient.sessionUndoFile,
  sessionFileDecisions: mockNinsorClient.sessionFileDecisions,
}));

vi.mock("@app/workbench", () => ({
  MonacoDiffView: ({ original, modified, filename, renderSideBySide, compactGutter }: {
    original: string;
    modified: string;
    filename?: string;
    renderSideBySide?: boolean;
    compactGutter?: boolean;
  }) => (
    <div
      data-testid="mock-monaco-diff"
      data-filename={filename}
      data-side-by-side={String(Boolean(renderSideBySide))}
      data-compact-gutter={String(Boolean(compactGutter))}
    >
      {`${original}=>${modified}`}
    </div>
  ),
  MonacoCodePreview: ({ value, filename }: { value: string; filename?: string }) => (
    <div data-testid="mock-monaco-preview" data-filename={filename}>
      {value}
    </div>
  ),
}));

function makeTwoFileMessages(): ChatMessage[] {
  return [
    {
      id: "msg-1",
      role: "assistant",
      complete: true,
      parts: [
        {
          kind: "tool_call",
          toolCall: {
            toolCallId: "tc-1",
            title: "write_file",
            kind: "write_file",
            status: "completed",
            content: [{ type: "diff", diff: { path: "src/first.ts", old: "", new: "a\nb\n" } }],
          },
        },
        {
          kind: "tool_call",
          toolCall: {
            toolCallId: "tc-2",
            title: "edit_file",
            kind: "edit_file",
            status: "completed",
            content: [{ type: "diff", diff: { path: "src/second.ts", old: "old\n", new: "new\n" } }],
          },
        },
      ],
    },
  ];
}

describe("SessionChangesReviewPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useFileReviewStore.setState({ decisionsBySession: {}, hydratedSessions: { "s-rev": true } });
  });

  afterEach(() => {
    cleanup();
  });

  it("renders all changed files serially in one list and toggles accordions cleanly without tab navigation", async () => {
    const messages = makeTwoFileMessages();
    const { container } = render(
      <SessionChangesReviewPanel
        open
        sessionId="s-rev"
        messages={messages}
        onClose={vi.fn()}
      />,
    );

    const rows = container.querySelectorAll("[data-testid='session-review-file-row']");
    expect(rows.length).toBe(2);
    expect(screen.getByText("2 Files")).toBeTruthy();

    await waitFor(() => {
      const diff = screen.getByTestId("mock-monaco-diff");
      expect(diff.getAttribute("data-filename")).toBe("src/first.ts");
      expect(diff.getAttribute("data-side-by-side")).toBe("false");
      expect(diff.getAttribute("data-compact-gutter")).toBe("true");
    });

    // Switch view mode to New inside first file row
    fireEvent.click(screen.getByTestId("review-view-mode-new"));
    expect(screen.getByTestId("mock-monaco-preview").getAttribute("data-filename")).toBe("src/first.ts");

    // Step to second file via Next file header control and toggle split view
    fireEvent.click(screen.getByRole("button", { name: "Next changed file" }));

    await waitFor(() => {
      const diffs = screen.getAllByTestId("mock-monaco-diff");
      expect(diffs.length).toBe(1);
      expect(diffs[0]!.getAttribute("data-filename")).toBe("src/second.ts");
      expect(diffs[0]!.getAttribute("data-side-by-side")).toBe("false");
    });

    fireEvent.click(screen.getByTestId("review-toggle-split"));
    expect(screen.getByTestId("mock-monaco-diff").getAttribute("data-side-by-side")).toBe("true");
  });

  it("invokes onOpenFileChanges directly from FileChangesComposerBar Review button without triggering app:open-diff", () => {
    const onOpenDiffListener = vi.fn();
    window.addEventListener("app:open-diff", onOpenDiffListener);
    const onOpenFileChanges = vi.fn();

    render(
      <FileChangesComposerBar
        sessionId="s-rev"
        messages={makeTwoFileMessages()}
        onOpenFileChanges={onOpenFileChanges}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Review" }));
    expect(onOpenFileChanges).toHaveBeenCalledWith("src/first.ts");
    expect(onOpenDiffListener).not.toHaveBeenCalled();

    window.removeEventListener("app:open-diff", onOpenDiffListener);
  });
});
