/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import type { ConfirmTone } from "./ConfirmDialog";
import { ModalShell, ModalHead, ModalBody, ModalFooter } from "./ModalShell";
import { ModalIcon } from "./ModalIcon";

export interface PromptDialogProps {
  open: boolean;
  title: string;
  description?: string;
  tone?: ConfirmTone;
  busy?: boolean;
  confirmLabel?: string;
  cancelLabel?: string;
   
  multiline?: boolean;
  placeholder?: string;
  defaultValue?: string;
   
  validate?: (value: string) => string | null | undefined;
   
  hint?: string;
  onConfirm: (value: string) => void;
  onCancel: () => void;
}

export function PromptDialog({
  open,
  title,
  description,
  tone = "info",
  busy = false,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  multiline = false,
  placeholder,
  defaultValue = "",
  validate,
  hint,
  onConfirm,
  onCancel,
}: PromptDialogProps) {
  const [value, setValue] = useState(defaultValue);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setValue(defaultValue);
      setError(null);
    }
  }, [open, defaultValue]);

  useEffect(() => {
    if (!open) return undefined;
    const handler = (event: KeyboardEvent) => {
      if (busy) return;
      if (event.key === "Enter" && !event.isComposing) {
         
        const el = event.target as HTMLElement | null;
        if (el?.closest("button, a, [role='button']")) return;
         
        if (multiline && !(event.metaKey || event.ctrlKey)) return;
        event.preventDefault();
        const reason = validate?.(value) ?? null;
        if (reason) { setError(reason); return; }
        onConfirm(value);
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [open, busy, multiline, value, validate, onCancel, onConfirm]);

  if (!open) return null;

  const submit = () => {
    const reason = validate?.(value) ?? null;
    if (reason) { setError(reason); return; }
    onConfirm(value);
  };

  const inputClass = `request-modal__input${multiline ? " request-modal__input--multiline" : ""}`;
  const eyebrowText =
    tone === "danger"
      ? "Caution"
      : tone === "warning"
      ? "Confirmation"
      : tone === "neutral"
      ? "Input Required"
      : "Input Required";

  return (
    <ModalShell
      open={open}
      tone={tone}
      size="sm"
      variant="prompt"
      ariaLabel={title}
      busy={busy}
      onClose={onCancel}
    >
      <ModalHead
        icon={<ModalIcon tone={tone === "neutral" ? "info" : tone} />}
        eyebrow={eyebrowText}
        title={title}
      />
      <ModalBody>
        {description ? <p className="request-modal__description">{description}</p> : null}
        {multiline ? (
          <textarea
            className={inputClass}
            value={value}
            placeholder={placeholder}
            autoFocus
            disabled={busy}
            onChange={(event) => { setValue(event.target.value); if (error) setError(null); }}
            rows={4}
          />
        ) : (
          <input
            type="text"
            className={inputClass}
            value={value}
            placeholder={placeholder}
            autoFocus
            disabled={busy}
            onChange={(event) => { setValue(event.target.value); if (error) setError(null); }}
          />
        )}
        {(hint || error) && (
          <p className={`request-modal__hint-inline${error ? " request-modal__hint-inline--error" : ""}`}>
            {error ?? hint}
          </p>
        )}
      </ModalBody>
      <ModalFooter hint={multiline ? "Shift+Enter for newline · Cmd/Ctrl+Enter to confirm" : "Press Esc to cancel · Enter to confirm"}>
        <button type="button" className="btn btn--ghost" onClick={onCancel} disabled={busy}>
          {cancelLabel}
        </button>
        <button
          type="button"
          className={`btn ${tone === "danger" ? "btn--danger" : "btn--primary"}`}
          onClick={submit}
          disabled={busy}
        >
          {confirmLabel}
        </button>
      </ModalFooter>
    </ModalShell>
  );
}
