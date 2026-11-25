 

























import { useLayoutEffect } from "react";
import {
  getStoredThemeName,
  getStoredThemeMode,
  getStoredThemePair,
} from "../theme-store";
import { initDisplayPreferences } from "../density-store";
import { resolveThemeVars, getThemeByName } from "../themes";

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

function isThemeName(v: string | null): v is import("../themes").ThemeName {
  if (!v) return false;
  return !!getThemeByName(v);
}

function readSystemPrefersDark(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function readPref(): "light" | "dark" | "system" {
  if (typeof window === "undefined") return "system";
  try {
    const v = window.localStorage.getItem("ninide.theme");
    return v === "light" || v === "dark" || v === "system" ? v : "system";
  } catch {
    return "system";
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
   
  const vars = resolveThemeVars(activeName);
  const root = document.documentElement;
   
   
   
  if (root.getAttribute("data-theme-name") === activeName) return;
  root.setAttribute("data-theme", theme.type);
  root.setAttribute("data-theme-name", theme.name);
  for (const [k, v] of Object.entries(vars)) {
    root.style.setProperty(k, v);
  }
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
