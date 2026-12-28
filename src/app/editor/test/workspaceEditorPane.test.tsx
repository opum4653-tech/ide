// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useWorkspaceTabsStore, type WorkspaceEditorTab } from "../workspaceTabsController";

afterEach(() => {
  cleanup();
});

vi.mock("@app/platform/electronApi", () => ({
  invoke: vi.fn(async () => ""),
  save: vi.fn(),
  listenSafe: vi.fn(async () => () => {}),
}));

vi.mock("@app/contract/ninsorAgentClient", () => ({
  brainArtifactDisplayTitle: (p: string, t?: string) => t || p.split(/[\\/]/).pop() || p,
  getEditorDiffData: vi.fn(),
  getGitFileDiffContent: vi.fn(),
  isBrainArtifactPath: () => false,
  classifyBrainDocument: () => "artifact",
  readBrainArtifact: vi.fn(),
  saveBrainArtifact: vi.fn(),
  ninsorAgentApprovePlan: vi.fn(),
  ninsorAgentRevisePlan: vi.fn(),
  requestEditorInlineCompletion: vi.fn(async () => null),
  runEditorInlineEdit: vi.fn(async () => ({ originalContent: "", modifiedContent: "" })),
  setEditorTelemetry: vi.fn(async () => {}),
  useAgentRuntimeConfig: () => ({
    inlineDiffs: true,
    themedDiffBackgrounds: true,
    toolbarOnSelection: true,
  }),
}));

vi.mock("@app/workbench", () => ({
  FilePreview: ({ filename, content }: { filename: string; content: string }) => (
    <div data-testid="file-preview-stub" data-filename={filename} data-content={content} />
  ),
  MonacoCodePreview: ({ language, value }: { language?: string; value: string }) => (
    <div data-testid="monaco-code-preview-stub" data-language={language}>
      {value}
    </div>
  ),
  MonacoDiffView: () => <div data-testid="monaco-diff-stub" />,
}));

vi.mock("@app/markdown", () => ({
  Markdown: ({
    children,
    documentMode,
  }: {
    children: string;
    documentMode?: boolean;
  }) => (
    <div data-testid="markdown-render-stub" data-document-mode={documentMode ? "true" : "false"}>
      {children}
    </div>
  ),
  MarkdownWidget: ({ html }: { html: string }) => (
    <div data-testid="markdown-widget-stub">{html}</div>
  ),
}));

import { WorkspaceEditorPane } from "../WorkspaceEditorPane";

function makeMarkdownTab(overrides: Partial<WorkspaceEditorTab> = {}): WorkspaceEditorTab {
  return {
    id: "file:/repo/ROADMAP.md",
    kind: "file",
    path: "/repo/ROADMAP.md",
    title: "ROADMAP.md",
    language: "markdown",
    content: "# Roadmap\n\n| Feature | Priority |\n| --- | --- |\n| Core | High |",
    savedContent: "# Roadmap\n\n| Feature | Priority |\n| --- | --- |\n| Core | High |",
    loading: false,
    saving: false,
    ...overrides,
  };
}

function StatefulEditorHarness() {
  const tab = useWorkspaceTabsStore((s) => s.tabs[0]);
  if (!tab) return null;
  return <WorkspaceEditorPane tab={tab} cwd="/repo" />;
}

describe("WorkspaceEditorPane official Markdown preview", () => {
  beforeEach(() => {
    useWorkspaceTabsStore.setState({
      tabs: [makeMarkdownTab()],
      activeTabId: "file:/repo/ROADMAP.md",
    });
  });

  it("always opens Markdown files in rendered Preview mode without any Preview/Source toggle", () => {
    render(<StatefulEditorHarness />);

    expect(screen.getByTestId("workspace-markdown-preview")).toBeTruthy();
    expect(screen.getByTestId("markdown-render-stub").getAttribute("data-document-mode")).toBe("true");
    expect(screen.queryByTestId("monaco-code-preview-stub")).toBeNull();
    expect(screen.queryByTestId("workspace-editor-mode-preview")).toBeNull();
    expect(screen.queryByTestId("workspace-editor-mode-source")).toBeNull();
  });

  it("renders image files via official FilePreview instead of Monaco raw bytes and hides Save", () => {
    const pngTab = makeMarkdownTab({
      id: "file:/repo/screen.png",
      path: "/repo/screen.png",
      title: "screen.png",
      language: "text",
      content: "data:image/png;base64,iVBORw0KGgo=",
      savedContent: "data:image/png;base64,iVBORw0KGgo=",
    });
    useWorkspaceTabsStore.setState({
      tabs: [pngTab],
      activeTabId: pngTab.id,
    });

    render(<StatefulEditorHarness />);

    expect(screen.getByTestId("workspace-media-preview")).toBeTruthy();
    const preview = screen.getByTestId("file-preview-stub");
    expect(preview.getAttribute("data-filename")).toBe("screen.png");
    expect(preview.getAttribute("data-content")).toBe("data:image/png;base64,iVBORw0KGgo=");
    expect(screen.queryByTestId("monaco-code-preview-stub")).toBeNull();
    expect(screen.queryByTitle("Save file (Ctrl+S)")).toBeNull();
  });
});
