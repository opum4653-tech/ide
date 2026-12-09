/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect } from "react";
import { localize } from "@app/nls";
import { ModalShell, type ModalTone } from "./ModalShell";

export type ConfirmTone = ModalTone;

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: ConfirmTone;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  tone = "info",
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  useEffect(() => {
    if (!open) return undefined;
    const handler = (event: KeyboardEvent) => {
      if (busy) return;
      if (event.key !== "Enter" || event.isComposing) return;

      const el = event.target as HTMLElement | null;
      if (el?.closest("button, a, [role='button'], input, select, textarea")) return;
      event.preventDefault();
      onConfirm();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [open, busy, onConfirm]);

  const confirmClass =
    "btn " + (tone === "danger" ? "btn--danger" : "btn--primary");

  return (
    <ModalShell
      open={open}
      tone={tone}
      size="sm"
      role="alertdialog"
      ariaLabel={title}
      busy={busy}
      onClose={onCancel}
    >
      <div className="monaco-dialog-box" data-testid="confirm-dialog">
        <div className="dialog-toolbar-row">
          <button
            type="button"
            className="request-modal__close"
            onClick={onCancel}
            disabled={busy}
            aria-label={localize("common.close", "Close")}
          >
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 6 L18 18" />
              <path d="M18 6 L6 18" />
            </svg>
          </button>
        </div>

        <div className="dialog-message-row">
          <div className="dialog-message-container">
            <h2 className="dialog-message">{title}</h2>
            {description ? <p className="dialog-message-detail">{description}</p> : null}
          </div>
        </div>

        <div className="dialog-buttons-row">
          <div className="dialog-buttons">
            <button
              type="button"
              className="btn btn--ghost"
              onClick={onCancel}
              disabled={busy}
            >
              {cancelLabel}
            </button>
            <button
              type="button"
              className={confirmClass}
              onClick={onConfirm}
              disabled={busy}
              autoFocus
            >
              {confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </ModalShell>
  );
}
