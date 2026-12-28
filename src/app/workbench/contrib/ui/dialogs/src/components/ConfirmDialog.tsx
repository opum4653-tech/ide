/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { X } from "lucide-react";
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
      <div
        className="monaco-dialog-box"
        data-testid="confirm-dialog"
        onKeyDown={(event) => {
          if (busy || event.key !== "Enter" || event.nativeEvent.isComposing) return;
          const el = event.target as HTMLElement | null;
          if (el?.closest("button, a, [role='button'], input, select, textarea")) return;
          event.preventDefault();
          onConfirm();
        }}
      >
        <div className="dialog-toolbar-row">
          <button
            type="button"
            className="request-modal__close"
            onClick={onCancel}
            disabled={busy}
            aria-label={localize("common.close", "Close")}
          >
            <X size={14} strokeWidth={2} aria-hidden="true" />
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
