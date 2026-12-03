/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Search, Settings2, X } from "lucide-react";
import { lazy, memo, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { TitleBar, TopbarActions } from "@ninide/ui-shell";
import { ChatShortcutOverlay, ChatView } from "@ninide/ui-conversation";
import { Sidebar, SidebarHeader, SidebarHeaderActions } from "@ninide/ui-sidebar";
import { PlaceholderPage } from "@/components/shared/PlaceholderPage";
import { EXPERTS_ROUTE_LABEL } from "@/lib/navigation/placeholderRoutes";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { Resizable } from "@ninide/ui-primitives";
import { TruncationBanner } from "@/components/TruncationBanner";
import { APP_BRAND_NAME } from "@ninide/platform/app-version";
import { folderTrustIsTrusted, piAnalyzeWorkspace, piOnWorkspaceAnalysis, setEditorTelemetry } from "@ninide/ui-contract/pi-client";
import { useProjectAnalysisStore } from "@ninide/ui-state/project-analysis-store";
import { IS_MACOS } from "@ninide/platform/platform";
import type { PluginCommandPayload } from "@ninide/ui-workbench";
import { useSlotComponent, useSlotPayloadValues } from "./slotBridge";
import { InitNotice } from "./chrome";
import { RightSidebar } from "./RightSidebar";
import { RoutePending } from "./RoutePending";
import { WorkbenchSkeleton } from "./WorkbenchSkeleton";
import { AppStatusBar } from "./AppStatusBar";
import { TerminalViewHost } from "@ninide/terminal/TerminalViewHost";
import { WorkspaceEditorPane, WorkspaceEditorTabStrip } from "@ninide/editor/WorkspaceEditorPane";
import { useWorkspaceTabsStore } from "@ninide/editor/workspaceTabsController";
import { CustomCommandModal } from "./CustomCommandModal";
import type { AppShellRuntime, SettingsSection } from "./types";
import type { TourModalHostHandle } from "./TourModalHost";

const HomePage = lazy(() =>
  import("@ninide/ui-settings").then((m) => ({ default: m.HomePage })),
);
const SettingsPanel = lazy(() =>
  import("@ninide/ui-settings").then((m) => ({ default: m.SettingsPanel })),
);
const TourModalHost = lazy(() =>
  import("./TourModalHost").then((m) => ({ default: m.TourModalHost })),
);
const SearchOverlay = lazy(() =>
  import("@ninide/ui-workbench").then((m) => ({ default: m.SearchOverlay })),
);
const FolderTrustDialog = lazy(() =>
  import("@ninide/ui-dialogs").then((m) => ({ default: m.FolderTrustDialog })),
);
const CasdoorSignInDialog = lazy(() =>
  import("@ninide/ui-dialogs").then((m) => ({ default: m.CasdoorSignInDialog })),
);
const TasksPanel = lazy(() =>
  import("@ninide/ui-automation").then((m) => ({ default: m.TasksPanel })),
);

function ConversationSurface(props: React.ComponentProps<typeof ChatView>) {
  const Component = useSlotComponent("conversation", ChatView);
  return <Component {...props} />;
}

function HomeSurface(props: React.ComponentProps<typeof HomePage>) {
  const Component = useSlotComponent("home", HomePage);
  return <Component {...props} />;
}

function SettingsSurface(props: React.ComponentProps<typeof SettingsPanel>) {
  const Component = useSlotComponent("overlay.settings", SettingsPanel);
  return <Component {...props} />;
}

function SearchSurface(props: React.ComponentProps<typeof SearchOverlay>) {
  const Component = useSlotComponent("overlay.search", SearchOverlay);
  const pluginCommands = useSlotPayloadValues<PluginCommandPayload>("plugin.command");
  return <Component {...props} pluginCommands={pluginCommands} />;
}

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

function TrustSurface(props: React.ComponentProps<typeof FolderTrustDialog>) {
  const Component = useSlotComponent("overlay.folder-trust", FolderTrustDialog);
  return <Component {...props} />;
}

function SignInSurface(props: React.ComponentProps<typeof CasdoorSignInDialog>) {
  const Component = useSlotComponent("overlay.sign-in", CasdoorSignInDialog);
  return <Component {...props} />;
}

function TasksSurface(props: React.ComponentProps<typeof TasksPanel>) {
  const Component = useSlotComponent("overlay.tasks", TasksPanel);
  return <Component {...props} />;
}

function MainContent({
  runtime,
  replayTour,
  rightSidebarVisible,
}: {
  runtime: AppShellRuntime;
  replayTour: () => void;
  rightSidebarVisible: boolean;
}) {
  const {
    init,
    initError,
    apiReady,
    placeholderView,
    currentSessionId,
    currentTitle,
    currentModelId,
    autoModelMode,
    models,
    workspaces,
    selectedWorkspaceCwd,
    streaming,
    extensionText,
    extensionTextNonce,
    extensionUiBySession,
    handlePlaceholder,
    handleNavigate,
    handleStartWithExpert,
    showToast,
    handleSelectWorkspace,
    handleLaunchDiscover,
    handleSendNew,
    handleSendContent,
    openSettings,
    handleModelChange,
    handleAutoModelModeChange,
    handleStartProject,
    handleStartProjectConversation,
    handleSendCurrent,
    handleCancel,
    handleRewound,
    handleForked,
    handleSelectSession,
    setPlaceholderView,
  } = runtime;

  if (placeholderView === "Settings") {
    return (
      <ErrorBoundary compact title="An error occurred in settings">
        <SettingsSurface
          open
          embedded
          onClose={() => runtime.setPlaceholderView(null)}
          onModelsChanged={runtime.refreshModels}
          initialSection={runtime.settingsSection}
          onOpenDataDirPicker={() => runtime.setDataDirOpen(true)}
          onReplayTour={replayTour}
        />
      </ErrorBoundary>
    );
  }
  if (initError) {
    return (
      <InitNotice
        tone="error"
        message={`Initialization failed: ${initError}`}
        hint={
          String(initError).toLowerCase().includes("bridge unavailable")
            ? `Electron preload bridge is unavailable or incompatible. Please restart ${APP_BRAND_NAME} or check Developer Tools.`
            : "Please configure your Model Provider API Key in Settings → Models."
        }
      />
    );
  }
  if (!init) return <WorkbenchSkeleton />;
  if (!init.ok) {
    return (
      <InitNotice
        tone="error"
        message={`Agent runtime not ready: ${init.auth.reason ?? "Unknown reason"}`}
        hint="Please configure your provider API Key in Settings → Models."
      />
    );
  }
  if (placeholderView) {
    return (
      <ErrorBoundary compact title="An error occurred in workspace view">
        <PlaceholderPage
          label={placeholderView}
          onPlaceholder={handlePlaceholder}
          onNavigate={handleNavigate}
          onGoHome={runtime.handleGoHome}
          onStartWithExpert={handleStartWithExpert}
          onToast={showToast}
          cwd={selectedWorkspaceCwd ?? ""}
          onSelectWorkspace={handleSelectWorkspace}
          sessionId={currentSessionId}
          onLaunch={handleLaunchDiscover}
          onSend={handleSendNew}
          onSendContent={handleSendContent}
          streaming={streaming}
          apiReady={apiReady}
          onOpenSettings={() => openSettings()}
          modelId={currentModelId}
          autoModelMode={autoModelMode}
          models={models}
          onModelChange={handleModelChange}
          onAutoModelModeChange={handleAutoModelModeChange}
          onStartProject={handleStartProject}
          onStartProjectConversation={handleStartProjectConversation}
        />
      </ErrorBoundary>
    );
  }
  if (currentSessionId) {
    const truncation = runtime.sessionEvents.truncations.get(currentSessionId);
    return (
      <ErrorBoundary compact title="An error occurred in conversation view">
        <div className="conversation-surface-wrap">
          {truncation && (
            <TruncationBanner
              truncation={truncation}
              onDismiss={runtime.sessionEvents.dismissTruncation}
              onRestore={runtime.sessionEvents.restoreTruncation}
            />
          )}
          <div className="conversation-body-actions">
            <TopbarActions
              sessionId={currentSessionId}
              title={currentTitle}
              onToast={showToast}
            />
          </div>
          <ConversationSurface
            rightSidebarVisible={rightSidebarVisible}
            onSend={handleSendCurrent}
            onSendContent={handleSendContent}
            onCancel={handleCancel}
            modelId={currentModelId}
            autoModelMode={autoModelMode}
            models={models}
            onModelChange={handleModelChange}
            onAutoModelModeChange={handleAutoModelModeChange}
            cwd={selectedWorkspaceCwd ?? ""}
            workspaces={workspaces}
            onSelectWorkspace={handleSelectWorkspace}
            onRewound={handleRewound}
            onForked={handleForked}
            onOpenSession={handleSelectSession}
            onToast={showToast}
            onSelectExpert={handleStartWithExpert}
            onNavigateConnectors={() => setPlaceholderView(EXPERTS_ROUTE_LABEL)}
            onOpenSettings={() => openSettings()}
            extensionText={extensionText}
            extensionTextNonce={extensionTextNonce}
            extensionUi={extensionUiBySession[currentSessionId]}
          />
        </div>
      </ErrorBoundary>
    );
  }
  return (
    <ErrorBoundary compact title="An error occurred in home view">
      <Suspense fallback={<RoutePending label="Loading home" />}>
        <HomeSurface
          onSend={handleSendNew}
          streaming={streaming}
          apiReady={apiReady}
          onOpenSettings={() => openSettings()}
          onPlaceholder={handlePlaceholder}
          modelId={currentModelId}
          autoModelMode={autoModelMode}
          models={models}
          onModelChange={handleModelChange}
          onAutoModelModeChange={handleAutoModelModeChange}
          cwd={selectedWorkspaceCwd ?? ""}
          workspaces={workspaces}
          onSelectWorkspace={handleSelectWorkspace}
          onSelectExpert={handleStartWithExpert}
          onNavigateConnectors={() => setPlaceholderView(EXPERTS_ROUTE_LABEL)}
        />
      </Suspense>
    </ErrorBoundary>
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
    settingsOpen,
    settingsSection,
    shortcutsOpen,
    searchOpen,
    trustRequest,
    placeholderView,
    signInOpen,
    setSignInOpen,
    setCasdoorSession,
    setSettingsOpen,
    setSearchOpen,
    setDataDirOpen,
    setPlaceholderView,
    setShortcutsOpen,
    setTrustRequest,
    sidebarCollapsed,
    setSidebarCollapsed,
    currentSessionId,
    currentTitle,
    handleNewSession,
    handleSelectSession,
    handleNavigate,
    handleOpenProjectFromSidebar,
    handleStartProjectConversation,
    openSettings,
    showToast,
    handlePlaceholder,
    handleSelectKnowledgeFromSearch,
    refreshModels,
    handleStartWithExpert,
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

              {placeholderView === "Settings" && (
                <div className="workspace-editor-tabs" role="tablist" aria-label="Open tabs">
                  <div className="workspace-editor-tab workspace-editor-tab--active" role="tab" aria-selected={true}>
                    <span className="workspace-editor-tab__label" aria-current="page">
                      <Settings2 size={14} strokeWidth={1.75} aria-hidden="true" />
                      <span>Settings</span>
                    </span>
                    <button
                      type="button"
                      className="workspace-editor-tab__close"
                      onClick={() => setPlaceholderView(null)}
                      aria-label="Close Settings tab"
                      title="Close Settings"
                    >
                      <X size={14} strokeWidth={1.75} />
                    </button>
                  </div>
                </div>
              )}
              <WorkspaceEditorTabStrip
                hasSettingsTab={placeholderView === "Settings"}
                onSelectChat={() => setPlaceholderView(null)}
              />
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
      <Suspense fallback={null}>
        <TourModalHost ref={tourHostRef} />
      </Suspense>
      <Suspense fallback={null}>
        <SearchSurface
          open={searchOpen}
          onClose={() => setSearchOpen(false)}
          onSelect={handleSelectSession}
          onSelectProject={handleOpenProjectFromSidebar}
          onSelectAssistant={() => handleNavigate("Assistant·Inbox")}
          onSelectKnowledge={handleSelectKnowledgeFromSearch}
          currentSessionId={currentSessionId}
          onSelectCalendar={() => handleNavigate("Assistant·Calendar")}
        />
        <SettingsSurface
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          onModelsChanged={refreshModels}
          initialSection={settingsSection}
          onOpenDataDirPicker={() => setDataDirOpen(true)}
          onReplayTour={replayTour}
        />
        <TrustSurface
          request={trustRequest}
          onResolve={(trusted) => {
            setTrustRequest(null);
            if (pendingTerminalOpenRef.current) {
              pendingTerminalOpenRef.current = false;
              if (trusted) {
                setTerminalOpen(true);
              } else {
                showToast("Terminal requires a trusted workspace.");
              }
            }
          }}
          onToast={showToast}
        />
        <SignInSurface
          open={signInOpen}
          onClose={() => setSignInOpen(false)}
          onSessionChange={setCasdoorSession}
          onOpenSettings={() => openSettings("account")}
          onToast={showToast}
        />
        {runtime.placeholderView !== EXPERTS_ROUTE_LABEL && (
          <TasksSurface refreshSignal={runtime.taskRefreshSignal} onToast={showToast} />
        )}
      </Suspense>
      <ChatShortcutOverlay
        open={shortcutsOpen}
        onOpenChange={(next) => { if (!next) setShortcutsOpen(false); }}
      />
      <CustomCommandModal
        open={customCmdModal.open}
        cwd={selectedWorkspaceCwd ?? undefined}
        initialName={customCmdModal.initialName}
        onClose={() => setCustomCmdModal((prev) => ({ ...prev, open: false }))}
        onSaved={(name) => showToast(`Saved custom command /${name}`)}
      />
      <AppStatusBar runtime={runtime} />
    </div>
  );
});
