/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useLayoutEffect, useRef, useState } from "react";
import { ChevronDownIcon, CloseIcon, CopyIcon, RefreshCwIcon } from "../icons";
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

function ToastCard({
  entry,
  onDismiss,
}: {
  entry: ToastEntryLike;
  onDismiss?: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [isTruncated, setIsTruncated] = useState(false);
  const msgRef = useRef<HTMLSpanElement | null>(null);
  const actionLabel = entry.action?.label ?? "";
  const isRefreshAction = /reconnect|refresh|retry/i.test(actionLabel);

  useLayoutEffect(() => {
    const el = msgRef.current;
    if (!el || expanded) return;
    const measure = () => {
      setIsTruncated(
        el.clientWidth > 0 ? el.scrollWidth > el.clientWidth + 1 : entry.message.length > 48,
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [entry.message, expanded]);

  return (
    <div
      className={[
        styles.toast,
        entry.kind === "warning"
          ? styles.warning
          : entry.kind === "error"
            ? styles.error
            : styles.info,
        expanded ? styles.toastExpanded : "",
      ]
        .filter(Boolean)
        .join(" ")}
      role="status"
    >
      <div className={styles.header}>
        <span
          ref={msgRef}
          className={expanded ? styles.messageExpanded : styles.message}
          title={isTruncated ? entry.message : undefined}
        >
          {entry.message}
        </span>
        <div className={styles.controls}>
          {entry.action ? (
            <button
              type="button"
              className={styles.iconBtn}
              onClick={(ev) => {
                ev.stopPropagation();
                entry.action?.onClick();
                onDismiss?.(entry.id);
              }}
              aria-label={entry.action.label}
              title={entry.action.hint ? `${entry.action.label} (${entry.action.hint})` : entry.action.label}
            >
              {isRefreshAction ? (
                <RefreshCwIcon size={13} aria-hidden="true" />
              ) : (
                <CopyIcon size={13} aria-hidden="true" />
              )}
            </button>
          ) : null}
          <button
            type="button"
            className={styles.iconBtn}
            onClick={() => onDismiss?.(entry.id)}
            aria-label={`Dismiss notification: ${entry.message}`}
            title="Close"
          >
            <CloseIcon size={13} aria-hidden="true" />
          </button>
        </div>
      </div>
      {(isTruncated || expanded) && (
        <div className={styles.expandBar}>
          <button
            type="button"
            className={styles.expandBtn}
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            aria-label={expanded ? "Collapse notification message" : "Expand notification message"}
            title={expanded ? "Show less" : "Show full message"}
          >
            <ChevronDownIcon
              size={12}
              className={expanded ? styles.chevronUp : undefined}
              aria-hidden="true"
            />
          </button>
        </div>
      )}
    </div>
  );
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
        {entries.map((entry) => (
          <ToastCard key={entry.id} entry={entry} onDismiss={onDismiss} />
        ))}
      </div>
    );
  }
  if (!message) return null;
  return <div className={styles.toast} role="status">{message}</div>;
}
