/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Sparkles } from "lucide-react";
import { localize } from "@app/nls";
import { ThemePicker } from "@app/ui-theme/components";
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
      <Sparkles size={15} strokeWidth={1.6} aria-hidden />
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
