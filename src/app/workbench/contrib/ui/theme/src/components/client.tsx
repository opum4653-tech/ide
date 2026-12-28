/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  createThemeStore,
  DEFAULT_THEME_PREFERENCE,
  getStoredThemeName,
  getStoredThemeMode,
  getStoredThemePair,
  type ThemeService,
  type ThemeStoreInternal,
} from "../controller/themeStore";
import type { Theme, ThemeName } from "../controller/index";
import { getThemeByName } from "../controller/themes";
import { ThemeInitializer } from "./ThemeInitializer";

export { ThemeInitializer };

function readStoredPreference(): Theme {
  if (typeof window === "undefined") return DEFAULT_THEME_PREFERENCE;
  const v = window.localStorage.getItem("app.theme");
  return v === "light" || v === "dark" || v === "system" ? v : DEFAULT_THEME_PREFERENCE;
}

/** @deprecated use ThemeStoreInternal via createThemeStore directly. Kept
 *  for back-compat with the v1 test suite that imports this type name. */
export type ThemeStore = ThemeStoreInternal;

const Ctx = createContext<ThemeService | null>(null);

let singleton: ThemeStoreInternal | null = null;

export function getOrCreateThemeService(): ThemeStoreInternal {
  if (!singleton) singleton = createThemeStore();
  return singleton;
}

export function __resetThemeService(): void {
  singleton = null;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const store = useMemo(() => getOrCreateThemeService(), []);

  useLayoutEffect(() => {
    store.syncDocument();
  }, [store]);
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function useTheme(): ThemeService {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useTheme must be used inside <ThemeProvider>");
  return ctx;
}

export function useThemeHook(): ThemeService {
  return useTheme();
}

export function useThemeSnapshot<T>(selector: (s: ThemeService) => T): T {
  const service = useTheme();
  return useSyncExternalStore(
    (fn) => service.subscribe(fn),
    () => selector(service),
    () => selector(service),
  );
}

export function applyTheme(
  ctx: {
    slots?: { register: (o: { name: string }, c: unknown) => () => void };
    theme?: ThemeService;
  } & Record<string, unknown>,
): () => void {
  const store = getOrCreateThemeService();
  if (ctx && typeof ctx === "object") {
    (ctx as Record<string, unknown>).theme = store;
  }
  return () => {};
}

export { readStoredPreference };

export interface ThemeSnapshot {
  preference: Theme;
  currentName: ThemeName;
  mode: "manual" | "system";
  pair: { light: ThemeName; dark: ThemeName };
  systemPrefersDark: boolean;
}

export function useThemeSnapshotV2(): ThemeSnapshot {
  const service = useTheme();
  const preference = useThemeSnapshot((s) => s.preference());
  const mode = useThemeSnapshot((s) => s.mode());
  const pair = useThemeSnapshot((s) => s.getPair());
  const currentName = useThemeSnapshot((s) => s.currentName());
  const systemPrefersDark = useThemeSnapshot((s) => s.systemPrefersDark());
  return { preference, currentName, mode, pair, systemPrefersDark };
}

/** @deprecated kept for the existing client.test.tsx */
export function useStoreName(): ThemeName | null {
  return getStoredThemeName();
}

export { getStoredThemeName, getStoredThemeMode, getStoredThemePair, getThemeByName };

export { ThemePicker } from "./ThemePicker";
export { ThemeCard } from "./ThemeCard";
export { initializeThemeSync, syncThemePolarity } from "./ThemeInitializer";

export { ThemeStudio } from "./ThemeStudio";
