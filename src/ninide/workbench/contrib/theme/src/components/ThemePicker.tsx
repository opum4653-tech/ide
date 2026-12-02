/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";

import { useTheme } from "./client";

import styles from "../styles/ThemePicker.module.css";

export interface ThemePickerProps {
  className?: string;
  label?: string;
  compact?: boolean;
}

export function ThemePicker({
  className,
  label = "Appearance mode",
  compact = true,
}: ThemePickerProps) {
  const service = useTheme();
  const [currentName, setCurrentName] = useState(() => service.currentName());
  const [mode, setMode] = useState(() => service.mode());

  useEffect(() => {
    const sync = () => {
      setCurrentName(service.currentName());
      setMode(service.mode());
    };
    return service.subscribe(sync);
  }, [service]);

  const selectedMode = mode === "system"
    ? "system"
    : currentName === "ninide-dark"
      ? "dark"
      : "light";
  const classNames = [
    styles.modePicker,
    compact ? styles.modePickerCompact : "",
    className ?? "",
  ].filter(Boolean).join(" ");

  return (
    <div className={classNames} role="group" aria-label={label}>
      <button
        type="button"
        className={styles.modeButton + (selectedMode === "dark" ? ` ${styles.modeButtonActive}` : "")}
        onClick={() => service.setThemeByName("ninide-dark")}
        aria-label="Dark mode"
        aria-pressed={selectedMode === "dark"}
        title="Dark mode"
      >
        <MoonIcon />
      </button>
      <button
        type="button"
        className={styles.modeButton + (selectedMode === "light" ? ` ${styles.modeButtonActive}` : "")}
        onClick={() => service.setThemeByName("ninide")}
        aria-label="Light mode"
        aria-pressed={selectedMode === "light"}
        title="Light mode"
      >
        <SunIcon />
      </button>
      <button
        type="button"
        className={styles.modeButton + (selectedMode === "system" ? ` ${styles.modeButtonActive}` : "")}
        onClick={() => service.setMode("system")}
        aria-label="Follow system appearance"
        aria-pressed={selectedMode === "system"}
        title="Follow system appearance"
      >
        <SystemIcon />
      </button>
    </div>
  );
}

function MoonIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M20.9 13A9 9 0 0 1 11 3.1 9 9 0 1 0 20.9 13Z" />
    </svg>
  );
}

function SunIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" />
    </svg>
  );
}

function SystemIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="3" y="4" width="18" height="13" rx="2" />
      <path d="M8 21h8m-4-4v4" />
    </svg>
  );
}
