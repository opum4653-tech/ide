/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { folderTrustRespond } from "@app/ui-contract/pi-client";
import { localize } from "@app/nls";
import { ModalShell } from "./ModalShell";

interface TrustRequest {
  cwd?: string;
  reason?: string;
  [key: string]: unknown;
}

interface FolderTrustDialogProps {
  request: TrustRequest | null;
  onResolve: (trusted?: boolean) => void;
  onToast?: (msg: string) => void;
}

export function FolderTrustDialog({ request, onResolve, onToast }: FolderTrustDialogProps) {
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setBusy(false);
  }, [request]);

  if (!request) return null;

  const cwd = request.cwd ?? "(unknown)";

  const respond = async (trusted: boolean) => {
    setBusy(true);
    let granted = false;
    try {
      await folderTrustRespond(cwd, trusted);
      granted = trusted;
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("app:folder-trust-changed", { detail: { cwd, trusted } }));
      }
    } catch (e) {
      onToast?.(`Folder trust response failed: ${String(e).replace(/^Error:\s*/, "")}`);
    } finally {
      setBusy(false);
      onResolve(granted);
    }
  };

  return (
    <ModalShell
      open={Boolean(request)}
      tone="neutral"
      size="md"
      role="dialog"
      ariaLabel={localize("dialog.folderTrust.aria", "Folder Trust")}
      busy={busy}
      onClose={() => void respond(false)}
    >
      <div className="monaco-dialog-box" data-testid="folder-trust-dialog">
        <div className="dialog-toolbar-row">
          <button
            type="button"
            className="request-modal__close"
            onClick={() => void respond(false)}
            disabled={busy}
            aria-label={localize("common.close", "Close")}
          >
            <svg
              viewBox="0 0 24 24"
              width="14"
              height="14"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M6 6 L18 18" />
              <path d="M18 6 L6 18" />
            </svg>
          </button>
        </div>

        <div className="dialog-message-row">
          <div className="dialog-message-container">
            <h2 className="dialog-message">
              {localize("dialog.folderTrust.title", "Do you trust the authors of the files in this folder?")}
            </h2>
            <p className="dialog-message-detail">
              {localize(
                "dialog.folderTrust.desc",
                "The agent will read/write files and execute tools in this workspace. Confirm you trust its contents.",
              )}
            </p>
            <div className="dialog-path" title={cwd}>
              <code>{cwd}</code>
            </div>
            {request.reason ? (
              <p className="dialog-detail-note">{String(request.reason)}</p>
            ) : null}
          </div>
        </div>

        <div className="dialog-buttons-row">
          <div className="dialog-buttons">
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => void respond(false)}
              disabled={busy}
            >
              {localize("dialog.folderTrust.deny", "Don't Trust")}
            </button>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => void respond(true)}
              disabled={busy}
              autoFocus
            >
              {localize("dialog.folderTrust.trust", "Trust Workspace")}
            </button>
          </div>
        </div>
      </div>
    </ModalShell>
  );
}
