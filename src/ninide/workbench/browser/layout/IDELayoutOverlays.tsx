/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { lazy, Suspense, type MutableRefObject, type RefObject } from "react";
import { ChatShortcutOverlay } from "@ninide/ui-conversation";
import { EXPERTS_ROUTE_LABEL } from "@/lib/navigation/placeholderRoutes";
import type { PluginCommandPayload } from "@ninide/ui-workbench";
import { useSlotComponent, useSlotPayloadValues } from "../app/slotBridge";
import { CustomCommandModal } from "../app/CustomCommandModal";
import type { AppShellRuntime } from "../app/types";
import type { TourModalHostHandle } from "../app/TourModalHost";

const TourModalHost = lazy(() =>
  import("../app/TourModalHost").then((m) => ({ default: m.TourModalHost })),
);
const SearchOverlay = lazy(() =>
  import("@ninide/ui-workbench").then((m) => ({ default: m.SearchOverlay })),
);
const SettingsPanel = lazy(() =>
  import("@ninide/ui-settings").then((m) => ({ default: m.SettingsPanel })),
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

function SettingsSurface(props: React.ComponentProps<typeof SettingsPanel>) {
  const Component = useSlotComponent("overlay.settings", SettingsPanel);
  return <Component {...props} />;
}

function SearchSurface(props: React.ComponentProps<typeof SearchOverlay>) {
  const Component = useSlotComponent("overlay.search", SearchOverlay);
  const pluginCommands = useSlotPayloadValues<PluginCommandPayload>("plugin.command");
  return <Component {...props} pluginCommands={pluginCommands} />;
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

export function IDELayoutOverlays({
  runtime,
  tourHostRef,
  pendingTerminalOpenRef,
  setTerminalOpen,
  replayTour,
  customCmdModal,
  onCloseCustomCmd,
}: {
  runtime: AppShellRuntime;
  tourHostRef: RefObject<TourModalHostHandle>;
  pendingTerminalOpenRef: MutableRefObject<boolean>;
  setTerminalOpen: (open: boolean) => void;
  replayTour: () => void;
  customCmdModal: { open: boolean; initialName: string };
  onCloseCustomCmd: () => void;
}) {
  const {
    settingsOpen,
    settingsSection,
    shortcutsOpen,
    searchOpen,
    trustRequest,
    signInOpen,
    setSignInOpen,
    setCasdoorSession,
    setSettingsOpen,
    setSearchOpen,
    setDataDirOpen,
    setShortcutsOpen,
    setTrustRequest,
    currentSessionId,
    handleSelectSession,
    handleNavigate,
    handleOpenProjectFromSidebar,
    openSettings,
    showToast,
    handleSelectKnowledgeFromSearch,
    refreshModels,
    selectedWorkspaceCwd,
  } = runtime;

  return (
    <>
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
        onClose={onCloseCustomCmd}
        onSaved={(name) => showToast(`Saved custom command /${name}`)}
      />
    </>
  );
}
