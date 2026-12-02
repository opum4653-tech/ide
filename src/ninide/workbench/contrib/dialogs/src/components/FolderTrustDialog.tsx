/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { ShieldCheckIcon, ShieldAlertIcon } from "@ninide/ui-primitives/icons";
import { folderTrustRespond } from "@ninide/ui-contract/pi-client";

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
        window.dispatchEvent(new CustomEvent("ninide:folder-trust-changed", { detail: { cwd, trusted } }));
      }
    } catch (e) {
      onToast?.(`Folder trust response failed: ${String(e).replace(/^Error:\s*/, "")}`);
    } finally {
      setBusy(false);
      onResolve(granted);
    }
  };

  return (
    <div className="modal-overlay trust-dialog__overlay">
      <div className="trust-dialog" role="dialog" aria-label="Folder Trust">
        <div className="trust-dialog__icon">
          <ShieldAlertIcon size="lg" />
        </div>
        <h2 className="trust-dialog__title">Trust this workspace directory?</h2>
        <p className="trust-dialog__desc">
          The agent is about to execute tools (reading/writing files, running commands) in this workspace.
          Please confirm you trust the contents of this directory.
        </p>
        <div className="trust-dialog__path" title={cwd}>
          <code>{cwd}</code>
        </div>
        {request.reason && (
          <p className="trust-dialog__reason">{String(request.reason)}</p>
        )}
        <div className="trust-dialog__actions">
          <button
            className="btn btn--ghost"
            onClick={() => respond(false)}
            disabled={busy}
          >
            Don't Trust
          </button>
          <button
            className="btn btn--primary"
            onClick={() => respond(true)}
            disabled={busy}
          >
            <ShieldCheckIcon size="sm" /> Trust Workspace
          </button>
        </div>
        <p className="trust-dialog__hint">
          Once trusted, automated tool executions will not prompt repeatedly. Reset anytime in Settings.
        </p>
      </div>
    </div>
  );
}
