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

const mockEditorRuntime = vi.hoisted(() => ({
  config: {
    inlineDiffs: true,
    themedDiffBackgrounds: true,
    toolbarOnSelection: true,
    tabEnabled: true,
    tabDelayMs: 120,
  },
  requestEditorInlineCompletion: vi.fn(async () => ({ completion: "const completed = 1;" })),
  lastInlineCompletion: null as
    | ((req: {
        filename?: string;
        language: string;
        value: string;
        cursorLine: number;
        cursorColumn: number;
      }) => Promise<string | null>)
    | null,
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
  requestEditorInlineCompletion: mockEditorRuntime.requestEditorInlineCompletion,
  runEditorInlineEdit: vi.fn(async () => ({ originalContent: "", modifiedContent: "" })),
  setEditorTelemetry: vi.fn(async () => {}),
  useAgentRuntimeConfig: () => mockEditorRuntime.config,
}));

vi.mock("@app/workbench", () => ({
  FilePreview: ({ filename, content }: { filename: string; content: string }) => (
    <div data-testid="file-preview-stub" data-filename={filename} data-content={content} />
  ),
  MonacoCodePreview: ({
    language,
    value,
    inlineCompletionEnabled,
    inlineCompletionDelayMs,
    onInlineCompletion,
  }: {
    language?: string;
    value: string;
    inlineCompletionEnabled?: boolean;
    inlineCompletionDelayMs?: number;
    onInlineCompletion?: (req: {
      filename?: string;
      language: string;
      value: string;
      cursorLine: number;
      cursorColumn: number;
    }) => Promise<string | null>;
  }) => {
    mockEditorRuntime.lastInlineCompletion = onInlineCompletion ?? null;
    return (
      <div
        data-testid="monaco-code-preview-stub"
        data-language={language}
        data-inline-enabled={inlineCompletionEnabled === false ? "false" : "true"}
        data-inline-delay={inlineCompletionDelayMs === undefined ? "" : String(inlineCompletionDelayMs)}
      >
        {value}
      </div>
    );
  },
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
    vi.clearAllMocks();
    mockEditorRuntime.lastInlineCompletion = null;
    mockEditorRuntime.config = {
      inlineDiffs: true,
      themedDiffBackgrounds: true,
      toolbarOnSelection: true,
      tabEnabled: true,
      tabDelayMs: 120,
    };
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

  it("forwards tabEnabled and tabDelayMs to MonacoCodePreview and gates inline completions when disabled", async () => {
    mockEditorRuntime.config = {
      inlineDiffs: true,
      themedDiffBackgrounds: true,
      toolbarOnSelection: true,
      tabEnabled: true,
      tabDelayMs: 240,
    };
    const tsTab = makeMarkdownTab({
      id: "file:/repo/index.ts",
      path: "/repo/index.ts",
      title: "index.ts",
      language: "typescript",
      content: "const x = 1;",
      savedContent: "const x = 1;",
    });
    useWorkspaceTabsStore.setState({
      tabs: [tsTab],
      activeTabId: tsTab.id,
    });

    const { rerender } = render(<StatefulEditorHarness />);
    const preview = screen.getByTestId("monaco-code-preview-stub");
    expect(preview.getAttribute("data-inline-enabled")).toBe("true");
    expect(preview.getAttribute("data-inline-delay")).toBe("240");

    const activeResult = await mockEditorRuntime.lastInlineCompletion?.({
      filename: "index.ts",
      language: "typescript",
      value: "const x = 1;",
      cursorLine: 1,
      cursorColumn: 7,
    });
    expect(activeResult).toBe("const completed = 1;");
    expect(mockEditorRuntime.requestEditorInlineCompletion).toHaveBeenCalledOnce();

    mockAgentUpdateTabDisabled();
    rerender(<StatefulEditorHarness />);
    expect(screen.getByTestId("monaco-code-preview-stub").getAttribute("data-inline-enabled")).toBe("false");
    const disabledResult = await mockEditorRuntime.lastInlineCompletion?.({
      filename: "index.ts",
      language: "typescript",
      value: "const x = 1;",
      cursorLine: 1,
      cursorColumn: 7,
    });
    expect(disabledResult).toBeNull();
    expect(mockEditorRuntime.requestEditorInlineCompletion).toHaveBeenCalledOnce();

    function mockAgentUpdateTabDisabled() {
      mockEditorRuntime.config = {
        ...mockEditorRuntime.config,
        tabEnabled: false,
      };
    }
  });
});
