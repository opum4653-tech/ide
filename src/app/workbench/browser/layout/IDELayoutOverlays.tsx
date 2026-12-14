/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { lazy, Suspense, type MutableRefObject, type RefObject } from "react";
import { ChatShortcutOverlay } from "@app/ui-conversation";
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
    shortcutsOpen,
    trustRequest,
    signInOpen,
    setSignInOpen,
    setCasdoorSession,
    setShortcutsOpen,
    setTrustRequest,
    openSettings,
    showToast,
    selectedWorkspaceCwd,
  } = runtime;

  return (
    <>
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
      <ChatShortcutOverlay
        open={shortcutsOpen}
        onOpenChange={(next) => {
          if (!next) setShortcutsOpen(false);
        }}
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
