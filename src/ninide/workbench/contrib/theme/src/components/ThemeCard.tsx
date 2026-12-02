/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ThemeDefinition } from "../controller/themes";
import styles from "../styles/ThemeCard.module.css";

export interface ThemeCardProps {
  theme: ThemeDefinition;
  active: boolean;
  onSelect(name: ThemeDefinition["name"]): void;
   
  variant?: "row" | "chip";
   
  showHeadingPreview?: boolean;
}

export function ThemeCard({
  theme,
  active,
  onSelect,
  variant = "row",
  showHeadingPreview = true,
}: ThemeCardProps) {
  const isChip = variant === "chip";
  const cls = (isChip ? styles.chip : styles.row) + (active ? " " + styles.active : "");
  const labelStyle: React.CSSProperties = showHeadingPreview
    ? { fontFamily: theme.headingFont ?? theme.font }
    : { fontFamily: theme.font };
  return (
    <button
      type="button"
      className={cls}
      onClick={() => onSelect(theme.name)}
      data-theme-name={theme.name}
      title={theme.label}
      aria-pressed={active}
    >
      <span
        className={isChip ? styles.chipDot : styles.swatch}
        style={{ background: theme.accent }}
        aria-hidden
      />
      <span
        className={isChip ? styles.chipLabel : styles.label}
        style={labelStyle}
      >
        {theme.label}
      </span>
      {active ? (
        <span className={isChip ? styles.chipCheck : styles.check} aria-hidden>✓</span>
      ) : null}
    </button>
  );
}
