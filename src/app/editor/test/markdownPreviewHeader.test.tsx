// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkspaceEditorPane } from "../WorkspaceEditorPane";
import type { WorkspaceEditorTab } from "../workspaceTabsController";

vi.mock("@app/workbench", () => ({
  MonacoCodePreview: () => <div data-testid="mock-monaco-code" />,
  MonacoDiffView: () => <div data-testid="mock-monaco-diff" />,
}));

vi.mock("@app/markdown", () => ({
  Markdown: ({ children }: { children: string }) => <div data-testid="mock-markdown-preview">{children}</div>,
  MarkdownWidget: ({ html, title }: { html: string; title?: string }) => (
    <div data-testid="mock-markdown-widget" data-title={title}>{html}</div>
  ),
}));

vi.mock("@app/contract/ninsorAgentClient", () => ({
  brainArtifactDisplayTitle: (path: string, explicit?: string) => {
    const base = path.replace(/\\/g, "/").split("/").pop()?.toLowerCase() ?? "";
    if (base === "implementation_plan.md" || base === "plan.md") return "Implementation Plan";
    if (base === "task.md") return "Task Checklist";
    if (base === "walkthrough.md") return "Walkthrough";
    return explicit || base;
  },
  classifyBrainDocument: (path: string) => {
    const base = path.replace(/\\/g, "/").split("/").pop()?.toLowerCase() ?? "";
    if (base === "implementation_plan.md" || base === "plan.md") return "plan";
    if (base === "task.md") return "task";
    if (base === "walkthrough.md") return "walkthrough";
    return "artifact";
  },
  isBrainArtifactPath: (path: string) => /\/brain\/[^/]+\/.+$/.test(path.replace(/\\/g, "/").toLowerCase()),
  ninsorAgentApprovePlan: vi.fn().mockResolvedValue({ ok: true }),
  ninsorAgentRevisePlan: vi.fn().mockResolvedValue({ ok: true }),
  readBrainArtifact: vi.fn(),
  saveBrainArtifact: vi.fn(),
  getEditorDiffData: vi.fn(),
  getGitFileDiffContent: vi.fn(),
  requestEditorInlineCompletion: vi.fn(),
  runEditorInlineEdit: vi.fn(),
  setEditorTelemetry: vi.fn(),
  useAgentRuntimeConfig: () => ({ inlineDiffs: true, themedDiffBackgrounds: true, toolbarOnSelection: true }),
}));

afterEach(() => {
  cleanup();
});

function makeTab(overrides: Partial<WorkspaceEditorTab> = {}): WorkspaceEditorTab {
  return {
    id: "file:readme",
    kind: "file",
    path: "C:/repo/README.md",
    title: "README.md",
    language: "markdown",
    content: "# Overview\n\nClean preview",
    savedContent: "# Overview\n\nClean preview",
    loading: false,
    saving: false,
    ...overrides,
  };
}

describe("WorkspaceEditorPane official Markdown preview & clean Brain header", () => {
  it("renders workspace Markdown strictly as preview with zero Preview/Source toggle", () => {
    render(<WorkspaceEditorPane tab={makeTab()} cwd="C:/repo" onClose={vi.fn()} />);

    expect(screen.queryByTestId("workspace-editor-mode-preview")).toBeNull();
    expect(screen.queryByTestId("workspace-editor-mode-source")).toBeNull();
    expect(screen.getByTestId("workspace-markdown-preview")).toBeTruthy();
    expect(screen.queryByTestId("mock-monaco-code")).toBeNull();
  });

  it("hides raw filesystem path and renders unified ArtifactPlanBar header for Brain documents", () => {
    const brainPath = "C:/Users/Sajala/.ninide/brain/session-123/implementation_plan.md";
    render(
      <WorkspaceEditorPane
        tab={makeTab({
          id: `file:${brainPath}`,
          path: brainPath,
          title: "Implementation Plan",
          isBrainArtifact: true,
        })}
        cwd="C:/repo"
        onClose={vi.fn()}
      />,
    );

    const pane = screen.getByTestId("workspace-editor-pane");
    expect(pane.textContent).not.toContain("C:/Users/Sajala/.ninide/brain");
    expect(screen.getByTestId("artifact-plan-bar")).toBeTruthy();
    expect(screen.getByTestId("artifact-plan-bar").textContent).toContain("Implementation Plan");
    fireEvent.click(screen.getByTestId("artifact-plan-review-trigger"));
    expect(pane.textContent).not.toContain("View Markdown source");
  });

  it("renders Brain HTML artifacts via MarkdownWidget preview instead of raw code", () => {
    const htmlBrainPath = "C:/Users/Sajala/.ninide/brain/session-123/card.html";
    render(
      <WorkspaceEditorPane
        tab={makeTab({
          id: `file:${htmlBrainPath}`,
          path: htmlBrainPath,
          title: "card",
          language: "html",
          isBrainArtifact: true,
          content: "<div>Interactive preview</div>",
          savedContent: "<div>Interactive preview</div>",
        })}
        cwd="C:/repo"
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByTestId("workspace-widget-preview")).toBeTruthy();
    expect(screen.getByTestId("mock-markdown-widget")).toBeTruthy();
    expect(screen.queryByTestId("mock-monaco-code")).toBeNull();
  });
});
