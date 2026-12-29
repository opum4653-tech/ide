// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useGlobalConfirmStore } from "@app/state/globalConfirmStore";
import { useWorkspaceTabsStore, type WorkspaceEditorTab } from "../workspaceTabsController";

const { invokeMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(async () => "const x = 1;\n"),
}));

vi.mock("@app/platform/electronApi", () => ({
  invoke: invokeMock,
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
  FilePreview: ({ filename }: { filename: string }) => <div data-testid="file-preview-stub">{filename}</div>,
  MonacoCodePreview: ({ value }: { value: string }) => <div data-testid="monaco-code-stub">{value}</div>,
  MonacoDiffView: () => <div data-testid="monaco-diff-stub" />,
}));

vi.mock("@app/markdown", () => ({
  Markdown: ({ children }: { children: string }) => <div>{children}</div>,
  MarkdownWidget: ({ html }: { html: string }) => <div>{html}</div>,
}));

import { WorkspaceEditorPane } from "../WorkspaceEditorPane";

function makeTab(id: string, path: string, overrides: Partial<WorkspaceEditorTab> = {}): WorkspaceEditorTab {
  const title = path.split(/[\\/]/).pop() || path;
  return {
    id,
    kind: "file",
    path,
    title,
    language: "typescript",
    content: "const a = 1;",
    savedContent: "const a = 1;",
    loading: false,
    saving: false,
    ...overrides,
  };
}

describe("WorkspaceEditorPane three-dot menu & real editor group actions", () => {
  beforeEach(() => {
    window.localStorage.clear();
    invokeMock.mockClear();
    useGlobalConfirmStore.setState({ pending: null });
    useWorkspaceTabsStore.setState({
      tabs: [
        makeTab("file:/repo/a.ts", "/repo/a.ts"),
        makeTab("file:/repo/b.ts", "/repo/b.ts", { content: "dirty", savedContent: "clean" }),
      ],
      activeTabId: "file:/repo/a.ts",
      previewEditorsEnabled: true,
      groupLocked: false,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("replaces header Ask AI, Save, and Close buttons with the three-dot menu button and VS Code items", () => {
    const tab = useWorkspaceTabsStore.getState().tabs[0]!;
    render(<WorkspaceEditorPane tab={tab} cwd="/repo" onClose={vi.fn()} />);

    expect(screen.queryByRole("button", { name: "Ask AI" })).toBeNull();
    expect(screen.queryByTitle("Save file (Ctrl+S)")).toBeNull();
    expect(screen.queryByTestId("workspace-editor-close")).toBeNull();

    const trigger = screen.getByTestId("workspace-editor-more-menu");
    fireEvent.click(trigger);

    expect(screen.getByTestId("editor-menu-show-opened").textContent).toContain("Show Opened Editors");
    expect(screen.getByTestId("editor-menu-close-all").textContent).toContain("Close All");
    expect(screen.getByTestId("editor-menu-close-all").textContent).toContain("Ctrl+K W");
    expect(screen.getByTestId("editor-menu-close-saved").textContent).toContain("Close Saved");
    expect(screen.getByTestId("editor-menu-close-saved").textContent).toContain("Ctrl+K U");
    expect(screen.getByTestId("editor-menu-preview-editors").getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("editor-menu-lock-group").getAttribute("aria-checked")).toBe("false");
    expect(screen.getByTestId("editor-menu-configure-editors").textContent).toContain("Configure Editors");
  });

  it("opens Opened Editors modal, filters tabs, switches active tab, and closes individual tabs", () => {
    const tab = useWorkspaceTabsStore.getState().tabs[0]!;
    render(<WorkspaceEditorPane tab={tab} cwd="/repo" />);

    fireEvent.click(screen.getByTestId("workspace-editor-more-menu"));
    fireEvent.click(screen.getByTestId("editor-menu-show-opened"));

    expect(screen.getByTestId("opened-editors-modal")).toBeTruthy();
    const filter = screen.getByTestId("opened-editors-filter");
    fireEvent.change(filter, { target: { value: "b.ts" } });
    expect(screen.queryByTestId("opened-editor-row-file:/repo/a.ts")).toBeNull();
    expect(screen.getByTestId("opened-editor-row-file:/repo/b.ts")).toBeTruthy();

    fireEvent.click(screen.getByTestId("opened-editor-row-file:/repo/b.ts").querySelector("button")!);
    expect(useWorkspaceTabsStore.getState().activeTabId).toBe("file:/repo/b.ts");
  });

  it("Close Saved closes clean tabs while keeping dirty tabs open", () => {
    const tab = useWorkspaceTabsStore.getState().tabs[0]!;
    const onToast = vi.fn();
    render(<WorkspaceEditorPane tab={tab} cwd="/repo" onToast={onToast} />);

    fireEvent.click(screen.getByTestId("workspace-editor-more-menu"));
    fireEvent.click(screen.getByTestId("editor-menu-close-saved"));

    const remaining = useWorkspaceTabsStore.getState().tabs;
    expect(remaining.map((t) => t.id)).toEqual(["file:/repo/b.ts"]);
    expect(useWorkspaceTabsStore.getState().activeTabId).toBe("file:/repo/b.ts");
    expect(onToast).toHaveBeenCalledWith("Closed 1 saved editor (1 unsaved kept open)");
  });

  it("Close All asks confirmation when dirty tabs exist and closes all after confirming", async () => {
    const tab = useWorkspaceTabsStore.getState().tabs[0]!;
    const onToast = vi.fn();
    render(<WorkspaceEditorPane tab={tab} cwd="/repo" onToast={onToast} />);

    fireEvent.click(screen.getByTestId("workspace-editor-more-menu"));
    fireEvent.click(screen.getByTestId("editor-menu-close-all"));

    const pending = useGlobalConfirmStore.getState().pending;
    expect(pending).not.toBeNull();
    useGlobalConfirmStore.getState().resolve(pending!.id, true);

    await waitFor(() => {
      expect(useWorkspaceTabsStore.getState().tabs).toHaveLength(0);
      expect(useWorkspaceTabsStore.getState().activeTabId).toBeNull();
    });
  });

  it("toggles Preview Editors and replaces unmodified preview tab until edited", async () => {
    useWorkspaceTabsStore.setState({ tabs: [], activeTabId: null, previewEditorsEnabled: true, groupLocked: false });

    await useWorkspaceTabsStore.getState().openFile("one.ts", "/repo");
    expect(useWorkspaceTabsStore.getState().tabs).toHaveLength(1);
    expect(useWorkspaceTabsStore.getState().tabs[0]?.isPreview).toBe(true);

    await useWorkspaceTabsStore.getState().openFile("two.ts", "/repo");
    expect(useWorkspaceTabsStore.getState().tabs.map((t) => t.title)).toEqual(["two.ts"]);

    useWorkspaceTabsStore.getState().updateContent("file:/repo/two.ts", "edited");
    expect(useWorkspaceTabsStore.getState().tabs[0]?.isPreview).toBe(false);

    await useWorkspaceTabsStore.getState().openFile("three.ts", "/repo");
    expect(useWorkspaceTabsStore.getState().tabs.map((t) => t.title)).toEqual(["two.ts", "three.ts"]);

    useWorkspaceTabsStore.getState().togglePreviewEditors();
    expect(useWorkspaceTabsStore.getState().previewEditorsEnabled).toBe(false);
    expect(useWorkspaceTabsStore.getState().tabs.every((t) => !t.isPreview)).toBe(true);
  });

  it("Lock Group blocks opening new files and dispatches app:editor-group-locked", async () => {
    const lockedSpy = vi.fn();
    window.addEventListener("app:editor-group-locked", lockedSpy);
    try {
      useWorkspaceTabsStore.getState().setGroupLocked(true);
      await useWorkspaceTabsStore.getState().openFile("blocked.ts", "/repo");

      expect(useWorkspaceTabsStore.getState().tabs.map((t) => t.id)).toEqual([
        "file:/repo/a.ts",
        "file:/repo/b.ts",
      ]);
      expect(lockedSpy).toHaveBeenCalledTimes(1);

      await useWorkspaceTabsStore.getState().openFile("b.ts", "/repo");
      expect(useWorkspaceTabsStore.getState().activeTabId).toBe("file:/repo/b.ts");

      // Closing all tabs unlocks an empty editor group so the user can never be deadlocked.
      useWorkspaceTabsStore.getState().closeAllTabs();
      expect(useWorkspaceTabsStore.getState().groupLocked).toBe(false);
      await useWorkspaceTabsStore.getState().openFile("fresh.ts", "/repo");
      expect(useWorkspaceTabsStore.getState().tabs.map((t) => t.id)).toEqual(["file:/repo/fresh.ts"]);

      // Even if localStorage persisted groupLocked=true while tabs are empty, openFile must succeed.
      useWorkspaceTabsStore.setState({ tabs: [], activeTabId: null, groupLocked: true });
      await useWorkspaceTabsStore.getState().openFile("recovered.ts", "/repo");
      expect(useWorkspaceTabsStore.getState().tabs.map((t) => t.id)).toEqual(["file:/repo/recovered.ts"]);
    } finally {
      window.removeEventListener("app:editor-group-locked", lockedSpy);
    }
  });

  it("Configure Editors dispatches app:open-settings targeting code section", () => {
    const spy = vi.fn();
    window.addEventListener("app:open-settings", spy);
    try {
      const tab = useWorkspaceTabsStore.getState().tabs[0]!;
      render(<WorkspaceEditorPane tab={tab} cwd="/repo" />);

      fireEvent.click(screen.getByTestId("workspace-editor-more-menu"));
      fireEvent.click(screen.getByTestId("editor-menu-configure-editors"));

      expect(spy).toHaveBeenCalledTimes(1);
      expect((spy.mock.calls[0]![0] as CustomEvent<{ section: string }>).detail).toEqual({
        section: "code",
      });
    } finally {
      window.removeEventListener("app:open-settings", spy);
    }
  });

  it("loads SVG as editable XML source, defaults to preview mode, and toggles to Monaco Source via ... menu", async () => {
    const svgSource = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><circle cx="12" cy="12" r="10"/></svg>`;
    invokeMock.mockResolvedValueOnce(svgSource);
    useWorkspaceTabsStore.setState({ tabs: [], activeTabId: null, previewEditorsEnabled: true, groupLocked: false });

    await useWorkspaceTabsStore.getState().openFile("icon.svg", "/repo");
    expect(invokeMock).toHaveBeenCalledWith("shellfs:read-text", {
      path: "/repo/icon.svg",
      cwd: "/repo",
      maxBytes: 512 * 1024,
    });

    const svgTab = useWorkspaceTabsStore.getState().tabs[0]!;
    expect(svgTab.language).toBe("xml");
    expect(svgTab.svgViewMode).toBe("preview");

    const { rerender } = render(<WorkspaceEditorPane tab={svgTab} cwd="/repo" />);
    expect(screen.getByTestId("workspace-svg-preview")).toBeTruthy();

    fireEvent.click(screen.getByTestId("workspace-editor-more-menu"));
    const modeItem = screen.getByTestId("editor-menu-svg-mode");
    expect(modeItem.textContent).toContain("View SVG Source");
    fireEvent.click(modeItem);

    const updated = useWorkspaceTabsStore.getState().tabs[0]!;
    expect(updated.svgViewMode).toBe("source");
    rerender(<WorkspaceEditorPane tab={updated} cwd="/repo" />);
    expect(screen.getByTestId("monaco-code-stub").textContent).toBe(svgSource);
  });
});
