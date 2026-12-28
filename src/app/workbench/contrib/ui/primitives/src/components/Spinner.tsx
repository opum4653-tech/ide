/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import styles from "../styles/Spinner.module.css";

export interface SpinnerProps {
  size?: number;
  label?: string;
  className?: string;
}

export function Spinner({ size = 16, label, className }: SpinnerProps) {
  const cls = className ? `${styles.spinner} ${className}` : styles.spinner;
  return (
    <span
      className={cls}
      style={{ width: size, height: size }}
      role="status"
      aria-label={label || "Loading"}
      data-testid="wb-dot-spinner"
    >
      <svg
        viewBox="0 0 16 16"
        width={size}
        height={size}
        fill="currentColor"
        aria-hidden="true"
        className={styles.svg}
      >
        <circle cx="4.75" cy="4.75" r="2.25" className={`${styles.dot} ${styles.dot1}`} />
        <circle cx="11.25" cy="4.75" r="2.25" className={`${styles.dot} ${styles.dot2}`} />
        <circle cx="11.25" cy="11.25" r="2.25" className={`${styles.dot} ${styles.dot3}`} />
        <circle cx="4.75" cy="11.25" r="2.25" className={`${styles.dot} ${styles.dot4}`} />
      </svg>
    </span>
  );
}
