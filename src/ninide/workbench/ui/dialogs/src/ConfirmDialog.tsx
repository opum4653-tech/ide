/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect } from "react";
import { ModalShell, ModalHead, ModalBody, ModalFooter, type ModalTone } from "./ModalShell";
import { ModalIcon } from "./ModalIcon";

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
  const eyebrowText =
    tone === "danger"
      ? "Caution"
      : tone === "warning"
      ? "Confirmation"
      : tone === "neutral"
      ? "Notice"
      : "Notice";

  return (
    <ModalShell
      open={open}
      tone={tone}
      size="sm"
      variant="prompt"
      role="alertdialog"
      className="request-modal--confirm"
      ariaLabel={title}
      busy={busy}
      onClose={onCancel}
    >
      <ModalHead
        icon={<ModalIcon tone={tone === "neutral" ? "info" : tone} />}
        eyebrow={eyebrowText}
        title={title}
      />
      {description ? (
        <ModalBody>
          <p className="request-modal__description">{description}</p>
        </ModalBody>
      ) : null}
      <ModalFooter>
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
      </ModalFooter>
    </ModalShell>
  );
}
