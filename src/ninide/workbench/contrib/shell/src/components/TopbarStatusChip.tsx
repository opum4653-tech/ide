/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ReactNode } from "react";
import styles from "../styles/TopbarStatusChip.module.css";

export type TopbarStatusTone = "ready" | "working" | "paused" | "offline" | "error";

export interface TopbarStatusChipProps {
  tone: TopbarStatusTone;
   
  label: string;
   
  detail?: string;
   
  onClick?(): void;
   
  pulse?: boolean;
   
  glyph?: ReactNode;
  className?: string;
}

const TONE_CLASS: Record<TopbarStatusTone, string> = {
  ready: styles.toneReady,
  working: styles.toneWorking,
  paused: styles.tonePaused,
  offline: styles.toneOffline,
  error: styles.toneError,
};

export function TopbarStatusChip({
  tone,
  label,
  detail,
  onClick,
  pulse,
  glyph,
  className,
}: TopbarStatusChipProps) {
  const shouldPulse = pulse ?? tone === "working";
  const tip = detail ? `${label} · ${detail}` : label;
  const aria = onClick && detail ? `${label}, ${detail}` : undefined;
  const cls =
    styles.chip +
    " " +
    TONE_CLASS[tone] +
    (shouldPulse ? " " + styles.pulse : "") +
    (className ? " " + className : "");

  const live = tone === "working" ? ("polite" as const) : undefined;

  const body = (
    <span className={styles.body} role="status" aria-live={live}>
      <span className={styles.dot} aria-hidden />
      {glyph ? (
        <span className={styles.glyph} aria-hidden>
          {glyph}
        </span>
      ) : null}
      <span className={styles.label}>{label}</span>
      {detail ? <span className={styles.detail}>{detail}</span> : null}
    </span>
  );

  if (onClick) {
    return (
      <button
        type="button"
        className={cls}
        aria-label={aria}
        title={tip}
        data-tone={tone}
        data-pulse={shouldPulse ? "true" : "false"}
        onClick={onClick}
      >
        {body}
      </button>
    );
  }

  return (
    <span
      className={cls}
      title={tip}
      data-tone={tone}
      data-pulse={shouldPulse ? "true" : "false"}
    >
      {body}
    </span>
  );
}
