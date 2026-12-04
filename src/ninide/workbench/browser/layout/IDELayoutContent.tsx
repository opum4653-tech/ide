/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { lazy, Suspense } from "react";
import { TopbarActions } from "@ninide/ui-shell";
import { ChatView } from "@ninide/ui-conversation";
import { PlaceholderPage } from "@/components/shared/PlaceholderPage";
import { EXPERTS_ROUTE_LABEL } from "@/lib/navigation/placeholderRoutes";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { TruncationBanner } from "@/components/TruncationBanner";
import { APP_BRAND_NAME } from "@ninide/platform/app-version";
import { useSlotComponent } from "../app/slotBridge";
import { InitNotice } from "../app/chrome";
import { RoutePending } from "../app/RoutePending";
import { WorkbenchSkeleton } from "../app/WorkbenchSkeleton";
import type { AppShellRuntime } from "../app/types";

const HomePage = lazy(() =>
  import("@ninide/ui-settings").then((m) => ({ default: m.HomePage })),
);
export const SettingsPanel = lazy(() =>
  import("@ninide/ui-settings").then((m) => ({ default: m.SettingsPanel })),
);

function ConversationSurface(props: React.ComponentProps<typeof ChatView>) {
  const Component = useSlotComponent("conversation", ChatView);
  return <Component {...props} />;
}

function HomeSurface(props: React.ComponentProps<typeof HomePage>) {
  const Component = useSlotComponent("home", HomePage);
  return <Component {...props} />;
}

export function SettingsSurface(props: React.ComponentProps<typeof SettingsPanel>) {
  const Component = useSlotComponent("overlay.settings", SettingsPanel);
  return <Component {...props} />;
}

export function MainContent({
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
