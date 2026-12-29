/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ReactNode } from "react";
import {
  resolveDefaultWatermarkEntries,
  resolveWatermarkBrandLabel,
  type WatermarkEntry,
  type WatermarkSurfaceKind,
} from "../controller/watermarkEntries";
import styles from "../styles/Watermark.module.css";

export interface WorkbenchWatermarkProps {
  surface?: WatermarkSurfaceKind;
  title?: string;
  subtitle?: string;
  entries?: readonly WatermarkEntry[];
  showShortcuts?: boolean;
  showBrandLabel?: boolean;
  compact?: boolean;
  backdrop?: boolean;
  action?: ReactNode;
  children?: ReactNode;
  className?: string;
}

/**
 * Single-source VS Code-aligned translucent UI watermark rendered across empty
 * editors, chat views, terminals, sidebars, tool panels, and startup surfaces.
 */
export function WorkbenchWatermark({
  surface = "panel",
  title,
  subtitle,
  entries,
  showShortcuts = false,
  showBrandLabel = true,
  compact = false,
  backdrop = false,
  action,
  children,
  className,
}: WorkbenchWatermarkProps) {
  const brandLabel = resolveWatermarkBrandLabel();
  const resolvedEntries = entries ?? resolveDefaultWatermarkEntries(surface);
  const rootClass = [
    styles.watermark,
    compact ? styles.compact : "",
    backdrop ? styles.backdrop : "",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      className={rootClass}
      data-testid="wb-watermark"
      data-watermark-surface={surface}
      aria-hidden={backdrop ? "true" : undefined}
    >
      <div className={styles.markWrap} aria-hidden="true">
        <svg
          className={styles.glyph}
          viewBox="0 0 256 256"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path d="M 38 44 L 72 44 L 72 196 L 38 196 Z" fill="currentColor" />
          <path
            d="M 68 44 L 104 44 L 170 162 L 170 44 L 200 44 L 200 196 L 164 196 L 98 78 L 98 196 L 68 196 Z"
            fill="currentColor"
          />
          <path
            d="M 182 88 L 210 120 L 182 152"
            stroke="currentColor"
            strokeWidth="16"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="134" cy="216" r="10" fill="currentColor" />
        </svg>
        {showBrandLabel && <span className={styles.brandLabel}>{brandLabel}</span>}
      </div>

      {title ? <h2 className={styles.title}>{title}</h2> : null}
      {subtitle ? <p className={styles.subtitle}>{subtitle}</p> : null}
      {children ? <div className={styles.body}>{children}</div> : null}

      {showShortcuts && resolvedEntries.length > 0 ? (
        <dl className={styles.shortcuts} aria-label={`${brandLabel} shortcuts`}>
          {resolvedEntries.map((item) => (
            <div key={item.id} className={styles.shortcutRow}>
              <dt className={styles.shortcutLabel}>{item.label}</dt>
              {item.keys && item.keys.length > 0 ? (
                <dd className={styles.shortcutKeys}>
                  {item.keys.map((keyPart, idx) => (
                    <kbd key={`${item.id}-${idx}`} className={styles.keycap}>
                      {keyPart}
                    </kbd>
                  ))}
                </dd>
              ) : null}
            </div>
          ))}
        </dl>
      ) : null}

      {action ? <div className={styles.action}>{action}</div> : null}
    </div>
  );
}
