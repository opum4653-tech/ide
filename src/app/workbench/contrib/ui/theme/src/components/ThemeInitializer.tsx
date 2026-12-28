/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useLayoutEffect } from "react";
import {
  DEFAULT_THEME_PREFERENCE,
  getStoredThemeName,
  getStoredThemeMode,
  getStoredThemePair,
} from "../controller/themeStore";
import { initDisplayPreferences } from "../controller/densityStore";
import { getThemeByName, getThemeColorData } from "../controller/themes";
import { applyWorkbenchColorTheme } from "../../../../../services/themes/browser/workbenchThemeService.js";

export interface ThemeInitializerProps {
  storageKey?: string;

  readOnly?: boolean;

  sync?: boolean;
}

function pickActiveName(
  pref: "light" | "dark" | "system",
  systemDark: boolean,
  mode: "manual" | "system",
  pair: { light: string; dark: string },
  stored: string | null,
): string {
  if (mode === "system") {
    return systemDark ? pair.dark : pair.light;
  }
  if (stored) return stored;
  return pref === "dark" ? pair.dark : pair.light;
}

function isThemeName(v: string | null): v is import("../controller/themes").ThemeName {
  if (!v) return false;
  return !!getThemeByName(v);
}

function readSystemPrefersDark(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function readPref(): "light" | "dark" | "system" {
  if (typeof window === "undefined") return DEFAULT_THEME_PREFERENCE;
  try {
    const v = window.localStorage.getItem("app.theme");
    return v === "light" || v === "dark" || v === "system" ? v : DEFAULT_THEME_PREFERENCE;
  } catch {
    return DEFAULT_THEME_PREFERENCE;
  }
}

function paintDocument(): void {
  if (typeof document === "undefined") return;
  const pref = readPref();
  const stored = getStoredThemeName();
  const mode = getStoredThemeMode();
  const pair = getStoredThemePair();
  const systemDark = readSystemPrefersDark();
  const activeName = pickActiveName(
    pref,
    systemDark,
    mode,
    pair as { light: string; dark: string },
    stored,
  );
  if (!isThemeName(activeName)) return;
  const theme = getThemeByName(activeName);
  if (!theme) return;
  const themeData = getThemeColorData(activeName);
  const root = document.documentElement;

  if (root.getAttribute("data-theme-name") === activeName) {
    if (document.body && !document.body.getAttribute("data-theme")) {
      document.body.setAttribute("data-theme", theme.type);
      document.body.setAttribute("data-theme-name", theme.name);
      document.body.setAttribute("data-vscode-theme-name", theme.label);
    }
    if (themeData) applyWorkbenchColorTheme(themeData);
    return;
  }
  root.setAttribute("data-theme", theme.type);
  root.setAttribute("data-theme-name", theme.name);
  if (document.body) {
    document.body.setAttribute("data-theme", theme.type);
    document.body.setAttribute("data-theme-name", theme.name);
    document.body.setAttribute("data-vscode-theme-name", theme.label);
  }
  if (themeData) applyWorkbenchColorTheme(themeData);
}

export function syncThemePolarity(isDark: boolean): void {
  if (typeof document === "undefined") return;
  const targetType = isDark ? "dark" : "light";
  const pair = getStoredThemePair() as { light: string; dark: string };
  const stored = getStoredThemeName();
  const storedTheme = isThemeName(stored) ? getThemeByName(stored) : undefined;
  const chosenName =
    storedTheme && storedTheme.type === targetType
      ? storedTheme.name
      : isDark
        ? pair.dark
        : pair.light;
  if (!isThemeName(chosenName)) return;
  const theme = getThemeByName(chosenName);
  if (!theme) return;
  const themeData = getThemeColorData(chosenName);
  const root = document.documentElement;
  root.setAttribute("data-theme", theme.type);
  root.setAttribute("data-theme-name", theme.name);
  if (document.body) {
    document.body.setAttribute("data-theme", theme.type);
    document.body.setAttribute("data-theme-name", theme.name);
    document.body.setAttribute("data-vscode-theme-name", theme.label);
  }
  if (themeData) applyWorkbenchColorTheme(themeData);
}

export function ThemeInitializer(_props: ThemeInitializerProps = {}): null {
  useLayoutEffect(() => {
    initDisplayPreferences();
    paintDocument();
  }, []);
  return null;
}

export function initializeThemeSync(): void {
  paintDocument();
}
