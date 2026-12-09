/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type ReactNode } from "react";
import { localize } from "@app/nls";
import { Modal } from "@app/ui-primitives";
import styles from "../styles/UpdateDialog.module.css";

export type UpdateDialogState = "idle" | "downloading" | "ready" | "error";

export interface UpdateNotes {
  version: string;
   
  date?: string;
  items: string[];
}

export interface UpdateDialogProps {
  open: boolean;
  currentVersion: string;
  nextVersion: string;
  notes?: UpdateNotes[];
  state: UpdateDialogState;
   
  progress?: number;
   
  error?: string;
  onLater(): void;
  onInstall(): void;
  onRestart(): void;
  onClose(): void;
}

function clamp01(n: number): number {
  if (Number.isNaN(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

export function UpdateDialog({
  open,
  currentVersion,
  nextVersion,
  notes,
  state,
  progress,
  error,
  onLater,
  onInstall,
  onRestart,
  onClose,
}: UpdateDialogProps) {
  if (!open) return null;

  const pct = Math.round(clamp01(progress ?? 0) * 100);

  const primary: ReactNode =
    state === "downloading" ? (
      <button type="button" className="btn btn--primary" disabled>
        {localize("shell.update.downloadingPct", "Downloading... {0}%", pct)}
      </button>
    ) : state === "ready" ? (
      <button type="button" className="btn btn--primary" onClick={onRestart}>
        {localize("shell.update.restartAndInstall", "Restart & Install")}
      </button>
    ) : state === "error" ? (
      <button type="button" className="btn btn--primary" onClick={onInstall}>
        {localize("shell.update.retry", "Retry")}
      </button>
    ) : (
      <button type="button" className="btn btn--primary" onClick={onInstall}>
        {localize("shell.update.download", "Download Update")}
      </button>
    );

  const secondary: ReactNode = (
    <button type="button" className="btn btn--ghost" onClick={onLater}>
      {state === "downloading" ? localize("shell.update.cancel", "Cancel") : localize("shell.update.remindLater", "Remind Me Later")}
    </button>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      unstyledBody
      className="request-modal request-modal--info request-modal--sm"
      ariaLabel={localize("shell.update.title", "Update Available")}
    >
      <div className="monaco-dialog-box" data-testid="update-dialog-overlay">
        <div className="dialog-toolbar-row">
          <button
            type="button"
            className="request-modal__close"
            aria-label={localize("shell.update.closeAria", "Close")}
            title={localize("shell.update.closeAria", "Close")}
            onClick={onClose}
          >
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 6 L18 18" />
              <path d="M18 6 L6 18" />
            </svg>
          </button>
        </div>

        <div className="dialog-message-row">
          <div className="dialog-message-container">
            <h2 id="ob-update-title" className="dialog-message">
              {localize("shell.update.title", "Update Available")}
            </h2>

            <div className={styles.versions}>
              <span className={styles.versionMuted}>v{currentVersion}</span>
              <span className={styles.arrow} aria-hidden>
                →
              </span>
              <span className={styles.versionNew}>v{nextVersion}</span>
            </div>

            {state === "downloading" && (
              <div
                className={styles.progress}
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={pct}
                aria-label={localize("shell.update.downloadProgressAria", "Download progress")}
              >
                <div className={styles.progressFill} style={{ width: `${pct}%` }} />
              </div>
            )}

            {state === "error" && (
              <p id="ob-update-error" className={styles.error} role="alert">
                {error ?? localize("shell.update.failedFallback", "Update failed. Please try again later.")}
              </p>
            )}

            <div className={styles.notes} style={{ marginTop: 10 }}>
              {notes && notes.length > 0 ? (
                notes.map((group) => (
                  <section key={group.version} className={styles.notesGroup}>
                    <div className={styles.notesHead}>
                      <span className={styles.notesVersion}>v{group.version}</span>
                      {group.date ? <span className={styles.notesDate}>{group.date}</span> : null}
                    </div>
                    <ul className={styles.notesList}>
                      {group.items.map((item, i) => (
                        <li key={`${group.version}-${i}`} className={styles.notesItem}>
                          {item}
                        </li>
                      ))}
                    </ul>
                  </section>
                ))
              ) : (
                <p className={styles.notesEmpty}>{localize("shell.update.noReleaseNotes", "No release notes included with this update.")}</p>
              )}
            </div>
          </div>
        </div>

        <div className="dialog-buttons-row">
          <div className="dialog-buttons">
            {secondary}
            {primary}
          </div>
        </div>
      </div>
    </Modal>
  );
}
