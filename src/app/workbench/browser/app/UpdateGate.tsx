/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useState } from "react";
import { UpdateDialog, type UpdateDialogState, type UpdateNotes } from "@app/shell";
import { APP_VERSION } from "@app/platform/appVersion";
import {
  downloadAvailableUpdate,
  getUpdateSnapshotState,
  installDownloadedUpdate,
  subscribeUpdateSnapshot,
  type IUpdateSnapshot,
} from "@app/platform/updateClient";

function toDialogState(snapshot: IUpdateSnapshot): UpdateDialogState | null {
  switch (snapshot.status) {
    case "available":
      return "idle";
    case "downloading":
      return "downloading";
    case "downloaded":
    case "updating":
    case "ready":
      return "ready";
    case "error":
      return snapshot.explicit && snapshot.version ? "error" : null;
    default:
      return null;
  }
}

export function UpdateGate({ onToast }: { onToast?: (message: string) => void } = {}) {
  const [snapshot, setSnapshot] = useState<IUpdateSnapshot>(() => getUpdateSnapshotState());
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null);

  useEffect(() => subscribeUpdateSnapshot(setSnapshot), []);

  const dialogState = toDialogState(snapshot);
  const nextVersion = snapshot.version ?? APP_VERSION;
  const open =
    dialogState !== null &&
    Boolean(snapshot.version) &&
    dismissedVersion !== nextVersion;

  const notes: UpdateNotes[] | undefined =
    snapshot.notes && snapshot.notes.length > 0
      ? [
          {
            version: nextVersion,
            date: snapshot.timestamp
              ? new Date(snapshot.timestamp).toLocaleDateString()
              : undefined,
            items: [...snapshot.notes],
          },
        ]
      : undefined;

  const handleClose = useCallback(() => {
    setDismissedVersion(nextVersion);
  }, [nextVersion]);

  const handleInstall = useCallback(() => {
    void downloadAvailableUpdate().catch((err) => {
      const msg = err instanceof Error ? err.message : String(err);
      onToast?.(msg);
    });
  }, [onToast]);

  const handleRestart = useCallback(() => {
    void installDownloadedUpdate().catch((err) => {
      const msg = err instanceof Error ? err.message : String(err);
      onToast?.(msg);
    });
  }, [onToast]);

  return (
    <UpdateDialog
      open={open}
      currentVersion={snapshot.currentVersion || APP_VERSION}
      nextVersion={nextVersion}
      notes={notes}
      state={dialogState ?? "idle"}
      progress={typeof snapshot.percent === "number" ? snapshot.percent / 100 : undefined}
      error={snapshot.error}
      onLater={handleClose}
      onInstall={handleInstall}
      onRestart={handleRestart}
      onClose={handleClose}
    />
  );
}
