/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { lazy, Suspense, type MutableRefObject, type RefObject } from "react";
import { SearchOverlay } from "@app/ui-workbench";
import { useSlotComponent } from "../app/slotBridge";
import { CustomCommandModal } from "../app/CustomCommandModal";
import type { AppShellRuntime } from "../app/types";
import type { TourModalHostHandle } from "../app/TourModalHost";

const TourModalHost = lazy(() =>
  import("../app/TourModalHost").then((m) => ({ default: m.TourModalHost })),
);
const FolderTrustDialog = lazy(() =>
  import("@app/ui-dialogs").then((m) => ({ default: m.FolderTrustDialog })),
);
const CasdoorSignInDialog = lazy(() =>
  import("@app/ui-dialogs").then((m) => ({ default: m.CasdoorSignInDialog })),
);

function SearchSurface(props: React.ComponentProps<typeof SearchOverlay>) {
  const Component = useSlotComponent("overlay.search", SearchOverlay);
  return <Component {...props} />;
}

function TrustSurface(props: React.ComponentProps<typeof FolderTrustDialog>) {
  const Component = useSlotComponent("overlay.folder-trust", FolderTrustDialog);
  return <Component {...props} />;
}

export function SignInSurface(props: React.ComponentProps<typeof CasdoorSignInDialog>) {
  const Component = useSlotComponent("overlay.sign-in", CasdoorSignInDialog);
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
    searchOpen,
    setSearchOpen,
    currentSessionId,
    handleSelectSession,
    handleSelectKnowledgeFromSearch,
    trustRequest,
    signInOpen,
    setSignInOpen,
    setCasdoorSession,
    setTrustRequest,
    openSettings,
    showToast,
    selectedWorkspaceCwd,
  } = runtime;

  return (
    <>
      <SearchSurface
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        currentSessionId={currentSessionId}
        onSelect={(sessionId, cwd) => {
          setSearchOpen(false);
          void handleSelectSession(sessionId, cwd);
        }}
        onSelectKnowledge={handleSelectKnowledgeFromSearch}
      />
      <Suspense fallback={null}>
        <TourModalHost ref={tourHostRef} />
      </Suspense>
      <Suspense fallback={null}>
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
          onOpenSettings={() => openSettings("general")}
          onToast={showToast}
        />
      </Suspense>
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
