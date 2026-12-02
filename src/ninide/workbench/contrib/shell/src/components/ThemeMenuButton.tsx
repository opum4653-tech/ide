/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from "@ninide/nls";
import { ThemePicker } from "@ninide/ui-theme/components";
import { ThemeBoundary } from "./ThemeBoundary";
import styles from "../styles/ThemeMenuButton.module.css";

export interface ThemeMenuButtonProps {
  label?: string;
  className?: string;
}

export function ThemeMenuButton({
  label,
  className,
}: ThemeMenuButtonProps) {
  const resolvedLabel = label ?? localize("shell.themeMenu.switchTheme", "Switch Theme");
  const fallback = (
    <button
      type="button"
      className={styles.button + " " + styles.buttonDisabled}
      aria-label={resolvedLabel}
      title={localize("shell.themeMenu.unavailable", "Themes unavailable")}
      data-testid="theme-menu-fallback"
      disabled
    >
      <SparkleGlyph />
    </button>
  );

  return (
    <span
      className={styles.host + (className ? " " + className : "")}
      data-testid="theme-menu-button"
    >
      <ThemeBoundary fallback={fallback}>
        <ThemePicker compact label={label} />
      </ThemeBoundary>
    </span>
  );
}

function SparkleGlyph() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M12 3l1.9 4.6L18.5 9l-4.6 1.9L12 15.5l-1.9-4.6L5.5 9l4.6-1.4L12 3Z" />
      <path d="M18 16.5l.8 1.9 1.9.8-1.9.8-.8 1.9-.8-1.9-1.9-.8 1.9-.8.8-1.9Z" />
    </svg>
  );
}
