/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { lazy } from "react";
import { PlaceholderPage } from "@/components/shared/PlaceholderPage";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { APP_BRAND_NAME } from "@app/platform/app-version";
import { useSlotComponent } from "../app/slotBridge";
import { InitNotice } from "../app/chrome";
import { WorkbenchSkeleton } from "../app/WorkbenchSkeleton";
import { SplitPaneContainer } from "./SplitPaneContainer";
import type { AppShellRuntime } from "../app/types";

export const SettingsPanel = lazy(() =>
  import("@app/ui-settings").then((m) => ({ default: m.SettingsPanel })),
);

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
    currentModelId,
    autoModelMode,
    models,
    selectedWorkspaceCwd,
    streaming,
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
  if (!init.ok && !init.noAgentActive) {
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
  return <SplitPaneContainer runtime={runtime} rightSidebarVisible={rightSidebarVisible} />;
}
