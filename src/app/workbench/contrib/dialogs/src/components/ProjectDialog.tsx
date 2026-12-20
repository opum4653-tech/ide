/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";
import { X } from "lucide-react";
import { localize } from "@app/nls";
import { ModalShell } from "./ModalShell";

export function ProjectInputDialog({
  title,
  label,
  initialValue = "",
  placeholder,
  confirmLabel = "Confirm",
  onCancel,
  onConfirm,
}: {
  title: string;
  label?: string;
  initialValue?: string;
  placeholder?: string;
  confirmLabel?: string;
  onCancel: () => void;
  onConfirm: (value: string) => void;
}) {
  const [value, setValue] = useState(initialValue);

  return (
    <ModalShell open={true} size="sm" role="dialog" ariaLabel={title} onClose={onCancel}>
      <div
        className="monaco-dialog-box"
        data-testid="project-input-dialog"
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing || !value.trim()) return;
          const el = event.target as HTMLElement | null;
          if (el?.closest("button, a, [role='button']")) return;
          event.preventDefault();
          onConfirm(value.trim());
        }}
      >
        <div className="dialog-toolbar-row">
          <button
            type="button"
            className="request-modal__close"
            onClick={onCancel}
            aria-label={localize("common.close", "Close")}
          >
            <X size={14} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>

        <div className="dialog-message-row">
          <div className="dialog-message-container">
            <h2 className="dialog-message">{title}</h2>
            <label className="create-colleague-field">
              {label ? <span className="dialog-message-detail">{label}</span> : null}
              <input
                className="create-colleague-input"
                value={value}
                placeholder={placeholder}
                autoFocus
                onChange={(event) => setValue(event.target.value)}
              />
            </label>
          </div>
        </div>

        <div className="dialog-buttons-row">
          <div className="dialog-buttons">
            <button type="button" className="btn btn--ghost" onClick={onCancel}>
              {localize("common.cancel", "Cancel")}
            </button>
            <button
              type="button"
              className="btn btn--primary"
              disabled={!value.trim()}
              onClick={() => onConfirm(value.trim())}
            >
              {confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </ModalShell>
  );
}

export function ProjectConfirmDialog({
  title,
  message,
  onCancel,
  onConfirm,
}: {
  title: string;
  message: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <ModalShell open={true} size="sm" role="alertdialog" ariaLabel={title} onClose={onCancel}>
      <div className="monaco-dialog-box" data-testid="project-confirm-dialog">
        <div className="dialog-toolbar-row">
          <button
            type="button"
            className="request-modal__close"
            onClick={onCancel}
            aria-label={localize("common.close", "Close")}
          >
            <X size={14} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>

        <div className="dialog-message-row">
          <div className="dialog-message-container">
            <h2 className="dialog-message">{title}</h2>
            <p className="dialog-message-detail">{message}</p>
          </div>
        </div>

        <div className="dialog-buttons-row">
          <div className="dialog-buttons">
            <button type="button" className="btn btn--ghost" onClick={onCancel}>
              {localize("common.cancel", "Cancel")}
            </button>
            <button type="button" className="btn btn--primary" onClick={onConfirm} autoFocus>
              {localize("common.confirm", "Confirm")}
            </button>
          </div>
        </div>
      </div>
    </ModalShell>
  );
}
