/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { listen } from "@ninide/platform/electron-api";
import { ConfirmDialog } from "@ninide/ui-dialogs";
import { browserRpc, type BrowserConfirmRequest } from "../../controller/browserController";

export function BrowserDialogs() {
  const [queue, setQueue] = useState<BrowserConfirmRequest[]>([]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listen<BrowserConfirmRequest>("browser://confirm-request", (ev) => {
      const payload = ev.payload;
      if (disposed || !payload?.requestId) return;
      setQueue((prev) => (prev.some((item) => item.requestId === payload.requestId) ? prev : [...prev, payload]));
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const pending = queue[0] ?? null;
  if (!pending) return null;

  return (
    <ConfirmDialog
      open
      tone={pending.kind === "sensitive_form" || pending.kind === "download" ? "warning" : "info"}
      title={pending.title}
      description={pending.details ? `${pending.message}\n${pending.details}` : pending.message}
      confirmLabel="Allow"
      cancelLabel="Deny"
      onConfirm={() => {
        const req = pending;
        setQueue((prev) => prev.filter((item) => item.requestId !== req.requestId));
        void browserRpc.resolveConfirm(req.requestId, true, req.kind === "origin");
      }}
      onCancel={() => {
        const req = pending;
        setQueue((prev) => prev.filter((item) => item.requestId !== req.requestId));
        void browserRpc.resolveConfirm(req.requestId, false, false);
      }}
    />
  );
}
