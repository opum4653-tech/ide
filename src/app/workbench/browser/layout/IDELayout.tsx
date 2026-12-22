/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Search, Settings } from "lucide-react";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { TitleBar } from "@app/ui-shell";
import { Sidebar, SidebarHeader, SidebarHeaderActions } from "@app/ui-sidebar";
import { SessionChangesReviewPanel } from "@app/ui-conversation";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { Resizable } from "@app/ui-primitives";
import { folderTrustIsTrusted, setEditorTelemetry } from "@app/ui-contract/pi-client";
import { IS_MACOS } from "@app/platform/platform";
import { useSlotComponent } from "../app/slotBridge";
import { RightSidebar } from "./RightSidebar";
import { TerminalViewHost } from "@app/terminal/TerminalViewHost";
import { WorkspaceEditorPane } from "@app/editor/WorkspaceEditorPane";
import { useWorkspaceTabsStore } from "@app/editor/workspaceTabsController";
import { MainContent } from "./IDELayoutContent";
import { IDELayoutOverlays } from "./IDELayoutOverlays";
import type { AppShellRuntime, SettingsSection } from "../app/types";
import type { TourModalHostHandle } from "../app/TourModalHost";

function SidebarSurface(props: React.ComponentProps<typeof Sidebar>) {
  const Component = useSlotComponent("sidebar", Sidebar);
  return (
    <Resizable
      edge="right"
      min={190}
      max={420}
      maxViewportFraction={0.26}
      defaultWidth={240}
      storageKey="app.sidebar.panelWidth"
      collapsible
      snapThreshold={115}
      onCollapse={props.onToggleCollapse}
      className="app__sidebar-shell"
      handleClassName="app__sidebar-handle"
      handleLabel="Drag to resize sidebar"
    >
      {IS_MACOS && (
        <SidebarHeader
          onToggleCollapse={props.onToggleCollapse}
          showActions
        />
      )}
      <Component {...props} />
    </Resizable>
  );
}

export const IDELayout = memo(function IDELayout({
  runtime,
  onCloseWorkspace,
}: {
  runtime: AppShellRuntime;
  onCloseWorkspace?: () => void;
}) {
  const {
    placeholderView,
    setSettingsOpen,
    setSearchOpen,
    setPlaceholderView,
    setTrustRequest,
    sidebarCollapsed,
    setSidebarCollapsed,
    currentSessionId,
    handleNewSession,
    handleSelectSession,
    handleNavigate,
    handleOpenProjectFromSidebar,
    handleStartProjectConversation,
    openSettings,
    showToast,
    handlePlaceholder,
    workspaces,
    selectedWorkspaceCwd,
    handleSelectWorkspace,
  } = runtime;

  const [rightSidebarOpen, setRightSidebarOpen] = useState(false);
  const [reviewPanel, setReviewPanel] = useState<{
    open: boolean;
    focusPath: string | null;
    sessionId?: string;
  }>({ open: false, focusPath: null });
  const [terminalOpen, setTerminalOpen] = useState(false);
  const pendingTerminalOpenRef = useRef(false);
  const [customCmdModal, setCustomCmdModal] = useState<{ open: boolean; initialName: string }>({
    open: false,
    initialName: "",
  });
  const editorTabs = useWorkspaceTabsStore((s) => s.tabs);
  const activeEditorTabId = useWorkspaceTabsStore((s) => s.activeTabId);
  const openEditorFile = useWorkspaceTabsStore((s) => s.openFile);
  const closeEditorTab = useWorkspaceTabsStore((s) => s.closeTab);
  const setActiveEditorTab = useWorkspaceTabsStore((s) => s.setActiveTab);
  const refreshOpenFiles = useWorkspaceTabsStore((s) => s.refreshOpenFiles);
  const activeEditorTab = editorTabs.find((t) => t.id === activeEditorTabId) ?? null;

  const toggleRightSidebar = useCallback(
    () =>
      setRightSidebarOpen((open) => {
        const next = !open;
        if (next) {
          setReviewPanel({ open: false, focusPath: null });
          setActiveEditorTab(null);
          window.dispatchEvent(new CustomEvent("app:close-tool-panel"));
        }
        return next;
      }),
    [setActiveEditorTab],
  );

  const toggleTerminalWithTrust = useCallback(() => {
    if (terminalOpen) {
      pendingTerminalOpenRef.current = false;
      setTerminalOpen(false);
      return;
    }
    const targetCwd = selectedWorkspaceCwd;
    if (!targetCwd) {
      setTerminalOpen(true);
      return;
    }
    void folderTrustIsTrusted(targetCwd)
      .then((trusted) => {
        if (trusted) {
          setTerminalOpen(true);
          return;
        }
        pendingTerminalOpenRef.current = true;
        setTrustRequest({
          cwd: targetCwd,
          reason: "Integrated Terminal requires folder trust to launch a shell in this workspace.",
        });
      })
      .catch(() => {
        pendingTerminalOpenRef.current = true;
        setTrustRequest({
          cwd: targetCwd,
          reason: "Integrated Terminal requires folder trust to launch a shell in this workspace.",
        });
      });
  }, [terminalOpen, selectedWorkspaceCwd, setTrustRequest]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === "`") {
        event.preventDefault();
        toggleTerminalWithTrust();
      }
    };
    const onOpenCustomCmd = (event: Event) => {
      const initialName =
        (event as CustomEvent<{ initialName?: string }>).detail?.initialName ?? "";
      setCustomCmdModal({ open: true, initialName });
    };
    const onOpenFile = (event: Event) => {
      const detail = (event as CustomEvent<{ path?: string; line?: number; endLine?: number }>).detail;
      const filePath = detail?.path;
      const line = detail?.line;
      const endLine = detail?.endLine;
      if (filePath) {
        setReviewPanel({ open: false, focusPath: null });
        setRightSidebarOpen(false);
        void openEditorFile(filePath, selectedWorkspaceCwd ?? undefined, line, endLine);
      }
    };
    const onOpenDiff = (event: Event) => {
      if (event.defaultPrevented) return;
      const detail = (event as CustomEvent<{ path?: string; sessionId?: string }>).detail;
      if (!detail?.path) return;
      event.preventDefault();
      setActiveEditorTab(null);
      setRightSidebarOpen(false);
      setReviewPanel({
        open: true,
        focusPath: detail.path,
        sessionId: detail.sessionId ?? currentSessionId ?? undefined,
      });
    };
    const onOpenReviewPanel = (event: Event) => {
      const detail = (event as CustomEvent<{ path?: string; sessionId?: string; toggle?: boolean }>).detail;
      setActiveEditorTab(null);
      setRightSidebarOpen(false);
      setReviewPanel((prev) => {
        if (detail?.toggle && prev.open && !detail.path) {
          return { open: false, focusPath: null };
        }
        return {
          open: true,
          focusPath: detail?.path ?? prev.focusPath,
          sessionId: detail?.sessionId ?? currentSessionId ?? undefined,
        };
      });
    };
    const onEditorTelemetry = (event: Event) => {
      const detail = (event as CustomEvent<{ activeFile?: string; cursorLine?: number; selectionPreview?: string }>).detail;
      if (detail) void setEditorTelemetry(detail).catch(() => undefined);
    };
    const onFileChangesResolved = (event: Event) => {
      const detail = (event as CustomEvent<{
        action?: string;
        path?: string;
        resolvedPath?: string;
        paths?: string[];
        cwd?: string;
      }>).detail;
      if (!detail || detail.action !== "undo") return;
      const targetPaths = detail.paths?.length
        ? detail.paths
        : detail.resolvedPath
          ? [detail.resolvedPath]
          : detail.path && detail.path !== "*"
            ? [detail.path]
            : undefined;
      void refreshOpenFiles(targetPaths, detail.cwd ?? selectedWorkspaceCwd ?? undefined);
    };
    const onToggleTerminalEvent = () => {
      toggleTerminalWithTrust();
    };
    const onOpenRightTool = () => {
      setActiveEditorTab(null);
      setReviewPanel({ open: false, focusPath: null });
    };
    const onOpenToolPanel = () => {
      setRightSidebarOpen(false);
      setActiveEditorTab(null);
      setReviewPanel({ open: false, focusPath: null });
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("app:toggle-terminal", onToggleTerminalEvent);
    window.addEventListener("app:open-custom-command-modal", onOpenCustomCmd);
    window.addEventListener("app:open-file", onOpenFile);
    window.addEventListener("app:open-diff", onOpenDiff);
    window.addEventListener("app:open-review-panel", onOpenReviewPanel);
    window.addEventListener("app:open-right-tool", onOpenRightTool);
    window.addEventListener("app:open-tool-panel", onOpenToolPanel);
    window.addEventListener("app:editor-telemetry", onEditorTelemetry);
    window.addEventListener("app:file-changes-resolved", onFileChangesResolved);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("app:toggle-terminal", onToggleTerminalEvent);
      window.removeEventListener("app:open-custom-command-modal", onOpenCustomCmd);
      window.removeEventListener("app:open-file", onOpenFile);
      window.removeEventListener("app:open-diff", onOpenDiff);
      window.removeEventListener("app:open-review-panel", onOpenReviewPanel);
      window.removeEventListener("app:open-right-tool", onOpenRightTool);
      window.removeEventListener("app:open-tool-panel", onOpenToolPanel);
      window.removeEventListener("app:editor-telemetry", onEditorTelemetry);
      window.removeEventListener("app:file-changes-resolved", onFileChangesResolved);
    };
  }, [currentSessionId, openEditorFile, refreshOpenFiles, selectedWorkspaceCwd, setActiveEditorTab, toggleTerminalWithTrust]);

  useEffect(() => {
    if (!activeEditorTabId) return;
    setReviewPanel({ open: false, focusPath: null });
    setRightSidebarOpen(false);
  }, [activeEditorTabId]);

  useEffect(() => {
    setReviewPanel({ open: false, focusPath: null });
    setActiveEditorTab(null);
  }, [currentSessionId, setActiveEditorTab]);

  useEffect(() => {
    const openTabs = editorTabs
      .map((t) => {
        const path = (t as { filePath?: string; path?: string }).filePath ?? (t as { path?: string }).path;
        if (!path) return null;
        return {
          path,
          label: t.title,
          isActive: t.id === activeEditorTabId,
          isDirty: Boolean((t as { dirty?: boolean; isDirty?: boolean }).dirty ?? (t as { isDirty?: boolean }).isDirty),
        };
      })
      .filter((t): t is NonNullable<typeof t> => t !== null);
    const activePath = openTabs.find((t) => t.isActive)?.path;
    void setEditorTelemetry({
      openTabs,
      ...(activePath ? { activeFile: activePath } : {}),
    }).catch(() => undefined);
  }, [editorTabs, activeEditorTabId]);

  const activeNav =
    placeholderView === "Settings"
      ? "Settings"
      : (placeholderView ?? (currentSessionId ? "" : "New Chat"));
  const showHomeRightSidebar =
    placeholderView !== "Settings" && (!currentSessionId || Boolean(placeholderView));

  const tourHostRef = useRef<TourModalHostHandle>(null);
  const replayTour = useCallback(() => {
    if (typeof window === "undefined") return;
    void import("@app/ui-onboarding")
      .then((m) => {
        m.clearOnboardingState(window.localStorage);
        m.resetTour(window.localStorage);
        setSettingsOpen(false);
        setPlaceholderView(null);
        tourHostRef.current?.start(0);
      })
      .catch(() => undefined);
  }, [setSettingsOpen, setPlaceholderView]);

  return (
    <div
      className={
        "app" +
        (IS_MACOS ? " app--macos" : "") +
        (rightSidebarOpen ? " app--right-sidebar-open" : "")
      }
      data-testid="ide-layout"
    >
      {!IS_MACOS && (
        <TitleBar
          onPlaceholder={handlePlaceholder}
          onGoHome={runtime.handleGoHome}
          onNewSession={runtime.handleNewSession}
          onSelectWorkspace={runtime.handleSelectWorkspace}
          onCloseFolder={onCloseWorkspace}
          hasOpenFolder={Boolean(selectedWorkspaceCwd)}
          onOpenSettings={() => openSettings()}
          onOpenSearch={() => setSearchOpen(true)}
          canNavigateBack={runtime.canNavigateBack}
          canNavigateForward={runtime.canNavigateForward}
          onNavigateBack={runtime.navigateBack}
          onNavigateForward={runtime.navigateForward}
          actions={
            <>
              <button
                type="button"
                className="titlebar__settings-button"
                aria-label="Search"
                title="Search (Ctrl+K)"
                onClick={() => setSearchOpen(true)}
              >
                <Search size={16} strokeWidth={1.75} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="titlebar__settings-button"
                aria-label="Settings"
                title="Settings"
                onClick={() => openSettings()}
              >
                <Settings size={16} strokeWidth={1.75} aria-hidden="true" />
              </button>
              <SidebarHeaderActions
                sidebarCollapsed={sidebarCollapsed}
                onToggleSidebar={() => setSidebarCollapsed((collapsed: boolean) => !collapsed)}
              />
              <button
                type="button"
                className="sidebar__icon-btn"
                aria-label={terminalOpen ? "Hide terminal" : "Show terminal"}
                title="Toggle Terminal (Ctrl+`)"
                onClick={toggleTerminalWithTrust}
              >
                <span
                  className={
                    terminalOpen ? "codicon codicon-layout-panel" : "codicon codicon-layout-panel-off"
                  }
                  aria-hidden="true"
                />
              </button>
              <button
                type="button"
                className="sidebar__icon-btn"
                aria-label={rightSidebarOpen ? "Hide right sidebar" : "Show right sidebar"}
                title={rightSidebarOpen ? "Hide right sidebar" : "Show right sidebar"}
                onClick={toggleRightSidebar}
              >
                <span
                  className={
                    rightSidebarOpen
                      ? "codicon codicon-layout-sidebar-right"
                      : "codicon codicon-layout-sidebar-right-off"
                  }
                  aria-hidden="true"
                />
              </button>
            </>
          }
        />
      )}
      <div
        className={
          "app__body" +
          (sidebarCollapsed ? " app__body--collapsed" : "")
        }
      >
        <div className="app__body-row">
        <ErrorBoundary compact title="An error occurred in sidebar view">
          <SidebarSurface
            onNewSession={handleNewSession}
            onSelect={handleSelectSession}
            onNavigate={handleNavigate}
            onOpenSettings={() => openSettings()}
            onOpenSettingsSection={(section: string) => openSettings(section as SettingsSection)}
            onOpenProject={handleOpenProjectFromSidebar}
            onStartProjectConversation={handleStartProjectConversation}
            activeWorkspaceCwd={selectedWorkspaceCwd}
            onSelectWorkspace={handleSelectWorkspace}
            onToggleCollapse={() => setSidebarCollapsed(true)}
            activeNav={activeNav}
          />
        </ErrorBoundary>
        <main
          id="main-content"
          className={
            "part editor app__main" +
            (placeholderView === "Settings" ? " app__main--settings" : "") +
            (!placeholderView ? " app__main--chat" : "")
          }
        >
          <div className="app__workspace-content">
            <div className="app__workspace-column">
              <div
                className={
                  "app__workspace-panel" +
                  (placeholderView === "Settings" ? " app__workspace-panel--settings-tab" : "")
                }
              >
                <div className="app__workspace-main">
                  <MainContent
                    runtime={runtime}
                    replayTour={replayTour}
                    rightSidebarVisible={rightSidebarOpen}
                  />
                </div>
              </div>
            </div>
            {activeEditorTab && placeholderView !== "Settings" && (
              <Resizable
                edge="left"
                min={360}
                max={920}
                maxViewportFraction={0.5}
                defaultWidth={540}
                storageKey="app.workspaceEditor.width"
                className="workspace-editor-shell"
                handleClassName="workspace-editor-shell__sash"
                handleLabel="Drag to resize editor"
              >
                <WorkspaceEditorPane
                  tab={activeEditorTab}
                  cwd={selectedWorkspaceCwd ?? undefined}
                  onClose={() => {
                    closeEditorTab(activeEditorTab.id);
                    setActiveEditorTab(null);
                  }}
                  onToast={showToast}
                />
              </Resizable>
            )}
            <SessionChangesReviewPanel
              open={reviewPanel.open && placeholderView !== "Settings"}
              sessionId={reviewPanel.sessionId ?? currentSessionId ?? undefined}
              cwd={selectedWorkspaceCwd ?? undefined}
              initialFocusPath={reviewPanel.focusPath}
              onClose={() => setReviewPanel({ open: false, focusPath: null })}
              onToast={showToast}
            />
            <RightSidebar
              visible={true}
              open={rightSidebarOpen}
              showHomePane={showHomeRightSidebar || placeholderView === "Settings"}
              onToggle={toggleRightSidebar}
              cwd={selectedWorkspaceCwd ?? undefined}
              workspaces={workspaces}
              onSelectWorkspace={handleSelectWorkspace}
            />
          </div>
        </main>
        </div>
        <TerminalViewHost
          open={terminalOpen}
          cwd={selectedWorkspaceCwd ?? undefined}
          onClose={() => setTerminalOpen(false)}
        />
      </div>
      <IDELayoutOverlays
        runtime={runtime}
        tourHostRef={tourHostRef}
        pendingTerminalOpenRef={pendingTerminalOpenRef}
        setTerminalOpen={setTerminalOpen}
        replayTour={replayTour}
        customCmdModal={customCmdModal}
        onCloseCustomCmd={() => setCustomCmdModal((prev) => ({ ...prev, open: false }))}
      />
    </div>
  );
});
