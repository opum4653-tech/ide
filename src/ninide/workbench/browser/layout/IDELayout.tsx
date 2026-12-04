/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Search, Settings2 } from "lucide-react";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { TitleBar } from "@ninide/ui-shell";
import { Sidebar, SidebarHeader, SidebarHeaderActions } from "@ninide/ui-sidebar";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { Resizable } from "@ninide/ui-primitives";
import { folderTrustIsTrusted, piAnalyzeWorkspace, piOnWorkspaceAnalysis, setEditorTelemetry } from "@ninide/ui-contract/pi-client";
import { useProjectAnalysisStore } from "@ninide/ui-state/project-analysis-store";
import { IS_MACOS } from "@ninide/platform/platform";
import { useSlotComponent } from "../app/slotBridge";
import { RightSidebar } from "./RightSidebar";
import { AppStatusBar } from "../app/AppStatusBar";
import { TerminalViewHost } from "@ninide/terminal/TerminalViewHost";
import { WorkspaceEditorPane, WorkspaceEditorTabStrip } from "@ninide/editor/WorkspaceEditorPane";
import { useWorkspaceTabsStore } from "@ninide/editor/workspaceTabsController";
import { MainContent } from "./IDELayoutContent";
import { IDELayoutOverlays } from "./IDELayoutOverlays";
import type { AppShellRuntime, SettingsSection } from "../app/types";
import type { TourModalHostHandle } from "../app/TourModalHost";

function SidebarSurface(props: React.ComponentProps<typeof Sidebar>) {
  const Component = useSlotComponent("sidebar", Sidebar);
  return (
    <Resizable
      edge="right"
      min={260}
      max={480}
      defaultWidth={320}
      storageKey="ninide.sidebar.width"
      className="app__sidebar-shell"
      handleClassName="app__sidebar-handle"
      handleLabel="Drag to resize sidebar"
    >
      <SidebarHeader
        onToggleCollapse={props.onToggleCollapse}
        showActions={IS_MACOS}
      />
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
  const [terminalOpen, setTerminalOpen] = useState(false);
  const pendingTerminalOpenRef = useRef(false);
  const [customCmdModal, setCustomCmdModal] = useState<{ open: boolean; initialName: string }>({
    open: false,
    initialName: "",
  });
  const editorTabs = useWorkspaceTabsStore((s) => s.tabs);
  const activeEditorTabId = useWorkspaceTabsStore((s) => s.activeTabId);
  const openEditorFile = useWorkspaceTabsStore((s) => s.openFile);
  const openSessionDiff = useWorkspaceTabsStore((s) => s.openSessionDiff);
  const refreshOpenFiles = useWorkspaceTabsStore((s) => s.refreshOpenFiles);
  const activeEditorTab = editorTabs.find((t) => t.id === activeEditorTabId) ?? null;

  const toggleRightSidebar = useCallback(
    () => setRightSidebarOpen((open) => !open),
    [],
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
      const filePath = (event as CustomEvent<{ path?: string; line?: number }>).detail?.path;
      const line = (event as CustomEvent<{ path?: string; line?: number }>).detail?.line;
      if (filePath) {
        void openEditorFile(filePath, selectedWorkspaceCwd ?? undefined, line);
      }
    };
    const onOpenDiff = (event: Event) => {
      const detail = (event as CustomEvent<{ path?: string; sessionId?: string; line?: number }>).detail;
      if (!detail?.path) return;
      event.preventDefault();
      void openSessionDiff(
        detail.path,
        detail.sessionId ?? currentSessionId ?? undefined,
        selectedWorkspaceCwd ?? undefined,
        detail.line,
      );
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
    window.addEventListener("keydown", onKey);
    window.addEventListener("ninide:open-custom-command-modal", onOpenCustomCmd);
    window.addEventListener("ninide:open-file", onOpenFile);
    window.addEventListener("ninide:open-diff", onOpenDiff);
    window.addEventListener("ninide:editor-telemetry", onEditorTelemetry);
    window.addEventListener("ninide:file-changes-resolved", onFileChangesResolved);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("ninide:open-custom-command-modal", onOpenCustomCmd);
      window.removeEventListener("ninide:open-file", onOpenFile);
      window.removeEventListener("ninide:open-diff", onOpenDiff);
      window.removeEventListener("ninide:editor-telemetry", onEditorTelemetry);
      window.removeEventListener("ninide:file-changes-resolved", onFileChangesResolved);
    };
  }, [currentSessionId, openEditorFile, openSessionDiff, refreshOpenFiles, selectedWorkspaceCwd, toggleTerminalWithTrust]);

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;
    void piOnWorkspaceAnalysis((snapshot) => {
      if (active) {
        useProjectAnalysisStore.getState().applySnapshot(snapshot);
      }
    }).then((fn) => {
      if (active) unlisten = fn;
      else fn();
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    const store = useProjectAnalysisStore.getState();
    store.setActiveCwd(selectedWorkspaceCwd ?? null);
    if (!selectedWorkspaceCwd) return;
    store.markAnalyzing(selectedWorkspaceCwd);
    let cancelled = false;
    void piAnalyzeWorkspace(selectedWorkspaceCwd)
      .then((snapshot) => {
        if (!cancelled) {
          useProjectAnalysisStore.getState().applySnapshot(snapshot);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [selectedWorkspaceCwd]);

  const activeNav =
    placeholderView === "Settings"
      ? "Customize"
      : (placeholderView ?? (currentSessionId ? "" : "New Chat"));
  const showHomeRightSidebar =
    placeholderView !== "Settings" && (!currentSessionId || Boolean(placeholderView));

  const tourHostRef = useRef<TourModalHostHandle>(null);
  const replayTour = useCallback(() => {
    if (typeof window === "undefined") return;
    void import("@ninide/ui-onboarding")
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
          onOpenShortcuts={() => runtime.setShortcutsOpen(true)}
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
                <Settings2 size={16} strokeWidth={1.75} aria-hidden="true" />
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
        <ErrorBoundary compact title="An error occurred in sidebar view">
          <SidebarSurface
            onNewSession={handleNewSession}
            onSelect={handleSelectSession}
            onNavigate={handleNavigate}
            onOpenSettings={() => openSettings()}
            onOpenSettingsSection={(section: string) => openSettings(section as SettingsSection)}
            onOpenProject={handleOpenProjectFromSidebar}
            onStartProjectConversation={handleStartProjectConversation}
            onToggleCollapse={() => setSidebarCollapsed(true)}
            activeNav={activeNav}
          />
        </ErrorBoundary>
        <main
          id="main-content"
          className={"app__main" + (placeholderView === "Settings" ? " app__main--settings" : "")}
        >
          <div className="app__workspace-content">
            <div
              className={
                "app__workspace-panel" +
                (placeholderView === "Settings" ? " app__workspace-panel--settings-tab" : "")
              }
            >
              {placeholderView !== "Settings" && (
                <WorkspaceEditorTabStrip
                  hasSettingsTab={false}
                  onSelectChat={() => setPlaceholderView(null)}
                />
              )}
              {activeEditorTab && placeholderView !== "Settings" ? (
                <WorkspaceEditorPane
                  tab={activeEditorTab}
                  cwd={selectedWorkspaceCwd ?? undefined}
                  onToast={showToast}
                />
              ) : (
                <MainContent
                  runtime={runtime}
                  replayTour={replayTour}
                  rightSidebarVisible={rightSidebarOpen}
                />
              )}
              <TerminalViewHost
                open={terminalOpen}
                cwd={selectedWorkspaceCwd ?? undefined}
                onClose={() => setTerminalOpen(false)}
              />
            </div>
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
      <IDELayoutOverlays
        runtime={runtime}
        tourHostRef={tourHostRef}
        pendingTerminalOpenRef={pendingTerminalOpenRef}
        setTerminalOpen={setTerminalOpen}
        replayTour={replayTour}
        customCmdModal={customCmdModal}
        onCloseCustomCmd={() => setCustomCmdModal((prev) => ({ ...prev, open: false }))}
      />
      <AppStatusBar runtime={runtime} />
    </div>
  );
});
