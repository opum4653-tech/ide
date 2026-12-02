/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import styles from "../styles/Toast.module.css";

export interface ToastActionLike {
  label: string;
  onClick: () => void;
  hint?: string;
}

export interface ToastEntryLike {
  id: string;
  message: string;
  kind?: "info" | "warning" | "error";
  ttlMs?: number;
  action?: ToastActionLike;
}

export function Toast({
  message,
  entries,
  onDismiss,
}: {
  message?: string | null;
  entries?: ReadonlyArray<ToastEntryLike>;
  onDismiss?: (id: string) => void;
}) {

  if (entries) {
    return (
      <div className={styles.stack} role="status" aria-live="polite">
        {entries.map((e) => (
          <div
            key={e.id}
            className={
              styles.toast +
              " " +
              (e.kind === "warning"
                ? styles.warning
                : e.kind === "error"
                  ? styles.error
                  : styles.info)
            }
            role="status"
          >
            {null}
            <button
              type="button"
              onClick={() => onDismiss?.(e.id)}
              aria-label={`Dismiss notification: ${e.message}`}
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: 8,
                flex: "1 1 auto",
                minWidth: 0,
                padding: 0,
                background: "none",
                border: 0,
                font: "inherit",
                color: "inherit",
                textAlign: "left",
                cursor: "pointer",
              }}
            >
              <span className={styles.message}>{e.message}</span>
              <span aria-hidden="true" style={{ marginLeft: "auto", opacity: 0.6, lineHeight: 1 }}>×</span>
            </button>
            {e.action ? (
              <button
                type="button"
                className={styles.action}
                onClick={(ev) => {
                  ev.stopPropagation();
                  e.action?.onClick();
                  onDismiss?.(e.id);
                }}
                aria-label={`${e.action.label}: ${e.message}`}
              >
                {e.action.label}
                {e.action.hint ? <span className={styles.actionHint}>{e.action.hint}</span> : null}
              </button>
            ) : null}
          </div>
        ))}
      </div>
    );
  }
  if (!message) return null;
  return <div className={styles.toast} role="status">{message}</div>;
}
