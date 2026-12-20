/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";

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
    : currentName === "app-dark"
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
        onClick={() => service.setThemeByName("app-dark")}
        aria-label="Dark mode"
        aria-pressed={selectedMode === "dark"}
        title="Dark mode"
      >
        <Moon size={16} strokeWidth={1.8} aria-hidden />
      </button>
      <button
        type="button"
        className={styles.modeButton + (selectedMode === "light" ? ` ${styles.modeButtonActive}` : "")}
        onClick={() => service.setThemeByName("app")}
        aria-label="Light mode"
        aria-pressed={selectedMode === "light"}
        title="Light mode"
      >
        <Sun size={16} strokeWidth={1.8} aria-hidden />
      </button>
      <button
        type="button"
        className={styles.modeButton + (selectedMode === "system" ? ` ${styles.modeButtonActive}` : "")}
        onClick={() => service.setMode("system")}
        aria-label="Follow system appearance"
        aria-pressed={selectedMode === "system"}
        title="Follow system appearance"
      >
        <Monitor size={16} strokeWidth={1.8} aria-hidden />
      </button>
    </div>
  );
}
