/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { localize } from "@app/nls";
import type { ConfirmTone } from "./ConfirmDialog";
import { ModalShell } from "./ModalShell";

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

  return (
    <ModalShell
      open={open}
      tone={tone}
      size="sm"
      ariaLabel={title}
      busy={busy}
      onClose={onCancel}
    >
      <div className="monaco-dialog-box" data-testid="prompt-dialog">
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
            {(hint || error) ? (
              <p className={`request-modal__hint-inline${error ? " request-modal__hint-inline--error" : ""}`}>
                {error ?? hint}
              </p>
            ) : null}
          </div>
        </div>

        <div className="dialog-buttons-row">
          <div className="dialog-buttons">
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
          </div>
        </div>
      </div>
    </ModalShell>
  );
}
