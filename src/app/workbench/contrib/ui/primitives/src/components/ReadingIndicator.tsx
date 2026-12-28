/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { BookOpen } from "lucide-react";
import styles from "../styles/ReadingIndicator.module.css";

export interface ReadingIndicatorProps {
  size?: number;
  label?: string;
  className?: string;
}

/**
 * Animated open-book indicator whose inner pages flip right-to-left around the
 * center spine during active reading, search, analysis, and thinking turns,
 * falling back to Lucide's static `BookOpen` under reduced-motion settings.
 */
export function ReadingIndicator({ size = 14, label, className }: ReadingIndicatorProps) {
  const cls = className ? `${styles.indicator} ${className}` : styles.indicator;
  return (
    <span
      className={cls}
      style={{ width: size, height: size }}
      role="status"
      aria-label={label || "Working"}
      data-testid="wb-reading-indicator"
    >
      <BookOpen
        size={size}
        strokeWidth={1.85}
        className={styles.reducedIcon}
        aria-hidden="true"
      />
      <svg
        viewBox="0 0 16 16"
        width={size}
        height={size}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={styles.svg}
      >
        <path d="M8 4v9.2" />
        <path d="M2 3.2h3.7A2.3 2.3 0 0 1 8 5.5v7.7a2 2 0 0 0-1.9-1.1H2.4a.4.4 0 0 1-.4-.4V3.6a.4.4 0 0 1 .4-.4Z" />
        <path d="M14 3.2h-3.7A2.3 2.3 0 0 0 8 5.5v7.7a2 2 0 0 1 1.9-1.1h3.7a.4.4 0 0 0 .4-.4V3.6a.4.4 0 0 0-.4-.4Z" />
        <path
          d="M8 5.4A2.1 2.1 0 0 1 10 3.7h2.9v7.1H9.9A2 2 0 0 0 8 12"
          className={styles.page}
          data-testid="wb-reading-indicator-page"
        />
        <path
          d="M8 5.4A2.1 2.1 0 0 1 10 3.7h2.9v7.1H9.9A2 2 0 0 0 8 12"
          className={`${styles.page} ${styles.pageDelayed}`}
          data-testid="wb-reading-indicator-page"
        />
      </svg>
    </span>
  );
}
