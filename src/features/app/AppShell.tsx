 


























import { Search, Settings2, X } from "lucide-react";
import {
  lazy,
  memo,
  Suspense,
  useCallback,
  useMemo,
  useRef,
  useState,
  type ComponentType,
} from "react";
import { GlobalConfirmHost } from "@/components/GlobalConfirmHost";
import { TitleBar } from "@ninide/ui-shell";
import { ChatShortcutOverlay } from "@ninide/ui-conversation";
import { Sidebar, SidebarHeader, SidebarHeaderActions } from "@ninide/ui-sidebar";
import { ChatView } from "@ninide/ui-conversation";
import { PlaceholderPage } from "@/components/shared/PlaceholderPage";
import { EXPERTS_ROUTE_LABEL } from "@/lib/navigation/placeholder-routes";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { Toast } from "@ninide/ui-primitives";
import { Resizable } from "@ninide/ui-primitives";
import { TruncationBanner } from "@/components/TruncationBanner";
import { APP_BRAND_NAME } from "@/lib/platform/app-version";
import { IS_MACOS } from "@/lib/platform/platform";
import { InitNotice } from "./chrome";
import { MainToolbar } from "./MainToolbar";
import { RightSidebar } from "./RightSidebar";
import { RoutePending } from "./RoutePending";
import { WorkbenchSkeleton } from "./WorkbenchSkeleton";
import { FeedbackGate } from "./FeedbackGate";
 
 
 
 
 
 
 
import { DataDirGate } from "./DataDirGate";
import { WhatsNewGate } from "./WhatsNewGate";
import type { PluginCommandPayload } from "@ninide/ui-workbench";
import { useSlotComponent, useSlotPayloadValues } from "./slot-bridge";
import { AppStatusBar } from "./AppStatusBar";
import type { AppShellRuntime, SettingsSection } from "./types";
import type { TourModalHostHandle } from "./TourModalHost";

 
const HomePage = lazy(() =>
  import("@ninide/ui-settings").then((m) => ({ default: m.HomePage })),
);
const SettingsPanel = lazy(() =>
  import("@ninide/ui-settings").then((m) => ({ default: m.SettingsPanel })),
);
const OnboardingWizard = lazy(() =>
  import("@ninide/ui-onboarding").then((m) => ({ default: m.OnboardingWizard })),
);
 
const TourModalHost = lazy(() =>
  import("./TourModalHost").then((m) => ({ default: m.TourModalHost })),
);
 
const DEFAULT_ONBOARDING_STEPS = [
  { id: "welcome", title: `Welcome to ${APP_BRAND_NAME}`, description: "Local-first AI development environment: sessions, code, and artifacts remain on your machine." },
  { id: "first-task", title: "Assign Your First Task", description: `Describe your goal in the composer. ${APP_BRAND_NAME} will break down tasks and produce deliverables.` },
  { id: "done", title: "Ready to Code", description: "Themes, model providers, and directories can be customized anytime in Settings." },
];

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

 






function SearchSurface(props: React.ComponentProps<typeof SearchOverlay>) {
  const Component = useSlotComponent("overlay.search", SearchOverlay);
  const pluginCommands = useSlotPayloadValues<PluginCommandPayload>("plugin.command");
  return <Component {...props} pluginCommands={pluginCommands} />;
}

 
function SettingsSurface(props: React.ComponentProps<typeof SettingsPanel>) {
  const Component = useSlotComponent("overlay.settings", SettingsPanel);
  return <Component {...props} />;
}

 
function TrustSurface(props: React.ComponentProps<typeof FolderTrustDialog>) {
  const Component = useSlotComponent("overlay.folder-trust", FolderTrustDialog);
  return <Component {...props} />;
}

 
function SignInSurface(props: React.ComponentProps<typeof CasdoorSignInDialog>) {
  const Component = useSlotComponent("overlay.sign-in", CasdoorSignInDialog);
  return <Component {...props} />;
}

 



function OnboardingSurface() {
  const Fallback = useMemo(
    () =>
      function OnboardingWizardFallback() {
        return <OnboardingWizard steps={DEFAULT_ONBOARDING_STEPS} />;
      },
    [],
  );
  const Component = useSlotComponent<ComponentType<Record<string, unknown>>>(
    "onboarding.wizard",
    Fallback as unknown as ComponentType<Record<string, unknown>>,
  );
  return <Component />;
}

 
function TourSurface() {
  const Component = useSlotComponent<ComponentType<Record<string, unknown>> | null>(
    "onboarding.tour",
    null,
  );
  if (!Component) return null;
  return <Component />;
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
    handleGoHome,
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

  if (placeholderView === "设置") {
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
        {truncation && (
          <TruncationBanner
            truncation={truncation}
            onDismiss={runtime.sessionEvents.dismissTruncation}
            onRestore={runtime.sessionEvents.restoreTruncation}
          />
        )}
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

 
export const AppShell = memo(function AppShell({ runtime }: { runtime: AppShellRuntime }) {
  const {
    settingsOpen,
    settingsSection,
    shortcutsOpen,
    searchOpen,
    trustRequest,
    placeholderView,
    feedbackOpen,
    signInOpen,
    setSignInOpen,
    setCasdoorSession,
    dataDirOpen,
    setSettingsOpen,
    setSearchOpen,
    setFeedbackOpen,
    setDataDirOpen,
    setPlaceholderView,
    setShortcutsOpen,
    setTrustRequest,
    sidebarCollapsed,
    setSidebarCollapsed,
    currentSessionId,
    currentTitle,
    toastQueue,
    dismissToast,
    handleNewSession,
    handleSelectSession,
    handleNavigate,
    handleOpenProjectFromSidebar,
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
  const toggleRightSidebar = useCallback(
    () => setRightSidebarOpen((open) => !open),
    [],
  );

  const activeNav =
    placeholderView === "设置"
      ? "Customize"
      : (placeholderView ?? (currentSessionId ? "" : "New Chat"));
  const showHomeRightSidebar =
    placeholderView !== "设置" && (!currentSessionId || Boolean(placeholderView));

   
   
   
   
   
   
   
   
   
   
   
   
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
    >
      {!IS_MACOS && (
        <TitleBar
          onPlaceholder={handlePlaceholder}
          onGoHome={runtime.handleGoHome}
          onNewSession={runtime.handleNewSession}
          onSelectWorkspace={runtime.handleSelectWorkspace}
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
                onToggleSidebar={() => setSidebarCollapsed((collapsed) => !collapsed)}
              />
            </>
          }
        />
      )}
      {placeholderView === "设置" && (
        <div className="workspace-editor-tabs">
          <div className="workspace-editor-tab">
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
      <div
        className={
          "app__body" +
          (sidebarCollapsed ? " app__body--collapsed" : "") +
          (placeholderView === "设置" ? " app__body--settings" : "")
        }
      >
        <ErrorBoundary compact title="An error occurred in sidebar view">
          <SidebarSurface
            onNewSession={handleNewSession}
            onSelect={handleSelectSession}
            onNavigate={handleNavigate}
            onOpenSettings={() => openSettings()}
            onOpenSettingsSection={(section: string) => openSettings(section as SettingsSection)}
            onToggleCollapse={() => setSidebarCollapsed(true)}
            activeNav={activeNav}
          />
        </ErrorBoundary>
        <main
          id="main-content"
          className={"app__main" + (placeholderView === "设置" ? " app__main--settings" : "")}
        >
          <div className="app__workspace-content">
            <div
              className={
                "app__workspace-panel" +
                (placeholderView === "设置" ? " app__workspace-panel--settings-tab" : "")
              }
            >
              {placeholderView !== "设置" && (
                <MainToolbar
                  sidebarCollapsed={sidebarCollapsed}
                  onExpandSidebar={() => setSidebarCollapsed(false)}
                  title={currentSessionId ? currentTitle : APP_BRAND_NAME}
                  sessionId={currentSessionId ?? undefined}
                  pinned={false}
                  onSessionsChanged={() => {}}
                  onOpenSettings={() => openSettings()}
                />
              )}
              <MainContent
                runtime={runtime}
                replayTour={replayTour}
                rightSidebarVisible={rightSidebarOpen}
              />
            </div>
            <RightSidebar
              visible={placeholderView !== "设置"}
              open={rightSidebarOpen}
              showHomePane={showHomeRightSidebar}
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
          onSelectAssistant={() => handleNavigate("助理·收件箱")}
          onSelectKnowledge={handleSelectKnowledgeFromSearch}
          currentSessionId={currentSessionId}
          onSelectCalendar={() => handleNavigate("助理·日程")}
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
          onResolve={() => setTrustRequest(null)}
          onToast={showToast}
        />
        {null}
        <SignInSurface
          open={signInOpen}
          onClose={() => setSignInOpen(false)}
          onSessionChange={setCasdoorSession}
          onOpenSettings={() => openSettings("account")}
          onToast={showToast}
        />
        {null}
        {runtime.placeholderView !== EXPERTS_ROUTE_LABEL && (
          <TasksSurface refreshSignal={runtime.taskRefreshSignal} onToast={showToast} />
        )}
        <OnboardingSurface />
        <TourSurface />
        {null}
        <WhatsNewGate />
        <FeedbackGate
          open={feedbackOpen}
          onClose={() => setFeedbackOpen(false)}
          onToast={showToast}
        />
        <DataDirGate
          open={dataDirOpen}
          onClose={() => setDataDirOpen(false)}
          onToast={showToast}
        />
      </Suspense>
      {null}
      <ChatShortcutOverlay
        open={shortcutsOpen}
        onOpenChange={(next) => { if (!next) setShortcutsOpen(false); }}
      />
      <GlobalConfirmHost />
      {null}
      <Toast entries={toastQueue} onDismiss={dismissToast} />
      <AppStatusBar runtime={runtime} />
    </div>
  );
});
