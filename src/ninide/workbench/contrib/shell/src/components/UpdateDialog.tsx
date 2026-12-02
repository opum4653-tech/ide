/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { localize } from "@ninide/nls";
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

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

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
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const previous = (
      typeof document !== "undefined" ? document.activeElement : null
    ) as HTMLElement | null;

    const focusables = (): HTMLElement[] => {
      const root = panelRef.current;
      if (!root) return [];
      return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE));
    };

    const first = focusables()[0];
    (first ?? panelRef.current)?.focus?.();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== "Tab") return;
      const list = focusables();
      if (list.length === 0) {
        e.preventDefault();
        return;
      }
      const active = document.activeElement as HTMLElement | null;
      const idx = active ? list.indexOf(active) : -1;
      if (e.shiftKey) {
        if (idx <= 0) {
          e.preventDefault();
          list[list.length - 1].focus();
        }
      } else if (idx === -1 || idx === list.length - 1) {
        e.preventDefault();
        list[0].focus();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      previous?.focus?.();
    };
  }, [open, onClose]);

  const handleBackdrop = useCallback(
    (e: React.MouseEvent) => {
      if (e.target === e.currentTarget) onClose();
    },
    [onClose],
  );

  if (!open) return null;
  if (typeof document === "undefined") return null;

  const pct = Math.round(clamp01(progress ?? 0) * 100);

  const primary: ReactNode =
    state === "downloading" ? (
      <button type="button" className={styles.btnPrimary} disabled>
        {localize("shell.update.downloadingPct", "Downloading... {0}%", pct)}
      </button>
    ) : state === "ready" ? (
      <button type="button" className={styles.btnPrimary} onClick={onRestart}>
        {localize("shell.update.restartAndInstall", "Restart & Install")}
      </button>
    ) : state === "error" ? (
      <button type="button" className={styles.btnPrimary} onClick={onInstall}>
        {localize("shell.update.retry", "Retry")}
      </button>
    ) : (
      <button type="button" className={styles.btnPrimary} onClick={onInstall}>
        {localize("shell.update.download", "Download Update")}
      </button>
    );

  const secondary: ReactNode = (
    <button type="button" className={styles.btnGhost} onClick={onLater}>
      {state === "downloading" ? localize("shell.update.cancel", "Cancel") : localize("shell.update.remindLater", "Remind Me Later")}
    </button>
  );

  const node = (

    <div className={styles.overlay} role="presentation" onClick={handleBackdrop} data-testid="update-dialog-overlay">
      <div
        ref={panelRef}
        className={styles.panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ob-update-title"
        aria-describedby={error ? "ob-update-error" : undefined}
        tabIndex={-1}
      >
        <header className={styles.header}>
          <h2 id="ob-update-title" className={styles.title}>
            {localize("shell.update.title", "Update Available")}
          </h2>
          <button
            type="button"
            className={styles.close}
            aria-label={localize("shell.update.closeAria", "Close")}
            title={localize("shell.update.closeAria", "Close")}
            onClick={onClose}
          >
            ✕
          </button>
        </header>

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

        <div className="styles-notes-wrap" style={{ display: "contents" }}>
        </div>
        <div className={styles.notes}>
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

        <footer className={styles.footer}>
          {secondary}
          {primary}
        </footer>
      </div>
    </div>
  );

  return createPortal(node, document.body);
}
