/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  THEMES,
  DEFAULT_THEME_PAIR,
  getThemeByName,
  getThemeColorData,
  getLegacyThemeType,
  type ThemeDefinition,
  type ThemeName,
  type ThemeType,
} from "./themes";
import { ColorThemeData } from "../../../../../services/themes/common/colorThemeData.ts";
import { applyWorkbenchColorTheme } from "../../../../../services/themes/browser/workbenchThemeService.ts";
import { ThemeTypeSelector } from "../../../../../../platform/workspace/theme/common/theme.ts";

export type ThemeMode = "manual" | "system";
export type ThemePreference = "light" | "dark" | "system";
export const DEFAULT_THEME_PREFERENCE: ThemePreference = "dark";

const STORAGE_KEY = "app.theme";
const STORAGE_NAME_KEY = "app.theme.name";
const STORAGE_MODE_KEY = "app.theme.mode";
const STORAGE_PAIR_LIGHT_KEY = "app.theme.pair.light";
const STORAGE_PAIR_DARK_KEY = "app.theme.pair.dark";

function safeGet(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {}
}

function readSystemPrefersDark(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function isThemeName(v: string | null | undefined): v is ThemeName {
  if (!v) return false;
  return THEMES.some((t) => t.name === v);
}

function isPreference(v: string | null): v is ThemePreference {
  return v === "light" || v === "dark" || v === "system";
}

function isMode(v: string | null): v is ThemeMode {
  return v === "manual" || v === "system";
}

function readPreference(): ThemePreference {
  const v = safeGet(STORAGE_KEY);
  return isPreference(v) ? v : DEFAULT_THEME_PREFERENCE;
}

function readName(): ThemeName | null {
  const v = safeGet(STORAGE_NAME_KEY);
  if (isThemeName(v)) return v;
  const legacyType = getLegacyThemeType(v);
  if (!legacyType) return null;

  const replacement = legacyType === "dark" ? DEFAULT_THEME_PAIR.dark : DEFAULT_THEME_PAIR.light;
  safeSet(STORAGE_NAME_KEY, replacement);
  safeSet(STORAGE_KEY, legacyType);
  return replacement;
}

function readMode(): ThemeMode {
  const v = safeGet(STORAGE_MODE_KEY);
  return isMode(v) ? v : "manual";
}

function readPair(): { light: ThemeName; dark: ThemeName } {
  const l = safeGet(STORAGE_PAIR_LIGHT_KEY);
  const d = safeGet(STORAGE_PAIR_DARK_KEY);
  return {
    light: isThemeName(l) ? l : DEFAULT_THEME_PAIR.light,
    dark: isThemeName(d) ? d : DEFAULT_THEME_PAIR.dark,
  };
}

export function getStoredThemeName(): ThemeName | null {
  return readName();
}

export function getStoredThemeMode(): ThemeMode {
  return readMode();
}

export function getStoredThemePair(): { light: ThemeName; dark: ThemeName } {
  return readPair();
}

function syncNativeTitleBarOverlay(type: ThemeType): void {
  if (typeof window === "undefined") return;
  const bridge = (
    window as unknown as {
      api?: {
        window?: {
          setTitleBarOverlay?: (options: {
            color: string;
            symbolColor: string;
          }) => Promise<boolean>;
        };
      };
    }
  ).api;
  if (!bridge?.window?.setTitleBarOverlay) return;
  const rootStyle = getComputedStyle(document.documentElement);
  const appSurface =
    document.querySelector<HTMLElement>(".app") ??
    document.querySelector<HTMLElement>(".startup-layout") ??
    document.body;
  const background = appSurface ? getComputedStyle(appSurface).backgroundColor : "";
  let color = type === "dark" ? "#1f1f1f" : "#ffffff";
  if (background && background !== "rgba(0, 0, 0, 0)" && background !== "transparent") {
    const rgb = background.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if (rgb) {
      color = `#${[rgb[1], rgb[2], rgb[3]]
        .map((part) => Number(part).toString(16).padStart(2, "0"))
        .join("")}`;
    } else if (/^#[0-9a-f]{6}/i.test(background)) {
      color = background.slice(0, 7);
    }
  }
  const fg = rootStyle.getPropertyValue("--vscode-titleBar-activeForeground").trim();
  const symbolColor = /^#[0-9a-f]{6}/i.test(fg)
    ? fg.slice(0, 7)
    : type === "dark"
      ? "#cccccc"
      : "#3b3b3b";
  void bridge.window.setTitleBarOverlay({ color, symbolColor });
}

function applyThemeAttrs(theme: ThemeDefinition | null): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const body = document.body;
  if (!theme) {
    lastAppliedType = null;
    root.removeAttribute("data-theme-name");
    body?.removeAttribute("data-theme-name");
    body?.removeAttribute("data-theme");
    return;
  }
  lastAppliedType = theme.type;
  root.setAttribute("data-theme", theme.type);
  root.setAttribute("data-theme-name", theme.name);
  if (body) {
    body.setAttribute("data-theme", theme.type);
    body.setAttribute("data-theme-name", theme.name);
    body.setAttribute("data-vscode-theme-name", theme.label);
  }

  const themeData = getThemeColorData(theme.name);
  if (themeData) {
    applyWorkbenchColorTheme(themeData);
  }

  for (const k of lastAppliedKeys) {
    root.style.removeProperty(k);
  }
  lastAppliedKeys = [];
  requestAnimationFrame(() => syncNativeTitleBarOverlay(theme.type));
}

export interface ThemeService {
  current(): ThemeType;
  preference(): ThemePreference;
  subscribe(fn: () => void): () => void;
  setPreference(theme: ThemePreference): void;
  setTheme(theme: ThemeType): void;
  toggle(): void;
  systemPrefersDark(): boolean;

  currentName(): ThemeName;
  mode(): ThemeMode;
  getPair(): { light: ThemeName; dark: ThemeName };
  setThemeByName(name: ThemeName): void;
  setPair(pair: Partial<{ light: ThemeName; dark: ThemeName }>): void;
  setMode(mode: ThemeMode): void;
  list(): ReadonlyArray<ThemeDefinition>;

  applyCustomTheme(theme: CustomThemeInput): void;

  syncDocument(): void;
}

export interface CustomThemeInput {
  name: string;
  type: "dark" | "light";
  vars: Record<string, string>;
  accent?: string;
  label?: string;
}

function pickActiveThemeName(
  preference: ThemePreference,
  systemDark: boolean,
  mode: ThemeMode,
  pair: { light: ThemeName; dark: ThemeName },
  stored: ThemeName | null,
): ThemeName {
  if (mode === "system") {
    return systemDark ? pair.dark : pair.light;
  }
  if (stored) return stored;

  return preference === "dark" ? pair.dark : pair.light;
}

export interface ThemeStoreInternal extends ThemeService {
  __theme(): ThemeDefinition | null;

  syncDocument(): void;
}

type CompatListener = (type: ThemeType) => void;

let lastAppliedType: ThemeType | null = null;

let lastAppliedKeys: string[] = [];
const compatListeners = new Set<CompatListener>();
let compatObserver: MutationObserver | null = null;

function installCompatObserver(): void {
  if (typeof document === "undefined" || typeof MutationObserver === "undefined") return;
  if (compatObserver) return;
  compatObserver = new MutationObserver(() => {
    const raw = document.documentElement.getAttribute("data-theme");
    if (raw !== "dark" && raw !== "light") return;
    if (raw === lastAppliedType) return;
    for (const fn of compatListeners) {
      try {
        fn(raw);
      } catch {}
    }
  });
  compatObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });
}

export function createThemeStore(): ThemeStoreInternal {
  const listeners = new Set<() => void>();
  let name: ThemeName | null = readName();
  let pref: ThemePreference = readPreference();
  let mode: ThemeMode = readMode();
  let pair: { light: ThemeName; dark: ThemeName } = readPair();
  let systemDark = readSystemPrefersDark();

  if (typeof window !== "undefined" && window.matchMedia) {
    const mql = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (e: MediaQueryListEvent) => {
      systemDark = e.matches;

      applyThemeAttrs(activeTheme());
      notify();
    };
    mql.addEventListener("change", onChange);
  }

  function notify() {
    for (const fn of listeners) {
      try {
        fn();
      } catch {}
    }
  }

  function activeName(): ThemeName {
    return pickActiveThemeName(pref, systemDark, mode, pair, name);
  }

  function activeTheme(): ThemeDefinition | null {
    return getThemeByName(activeName());
  }

  const service: ThemeService = {
    current() {
      const t = activeTheme();
      return (t?.type ?? (systemDark ? "dark" : "light")) as ThemeType;
    },
    preference() {
      return pref;
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    setPreference(theme) {
      pref = theme;
      safeSet(STORAGE_KEY, theme);
      if (theme === "system") {
        mode = "system";
        safeSet(STORAGE_MODE_KEY, "system");
      } else if (activeTheme()?.type !== theme) {
        mode = "manual";
        safeSet(STORAGE_MODE_KEY, "manual");
        if (name !== null) {
          const nextName = theme === "dark" ? pair.dark : pair.light;
          name = nextName;
          safeSet(STORAGE_NAME_KEY, nextName);
        }
      }
      applyThemeAttrs(activeTheme());
      notify();
    },
    setTheme(theme) {
      service.setPreference(theme);
    },
    toggle() {
      service.setPreference(activeTheme()?.type === "dark" ? "light" : "dark");
    },
    systemPrefersDark() {
      return systemDark;
    },
    currentName() {
      return activeName();
    },
    mode() {
      return mode;
    },
    getPair() {
      return pair;
    },
    setThemeByName(next) {
      if (!isThemeName(next)) return;
      name = next;
      pref = getThemeByName(next)?.type ?? pref;
      safeSet(STORAGE_NAME_KEY, next);
      safeSet(STORAGE_KEY, pref);

      mode = "manual";
      safeSet(STORAGE_MODE_KEY, "manual");
      applyThemeAttrs(getThemeByName(next));
      notify();
    },
    setPair(next) {
      let changed = false;
      if (next.light && isThemeName(next.light) && next.light !== pair.light) {
        pair = { ...pair, light: next.light };
        safeSet(STORAGE_PAIR_LIGHT_KEY, next.light);
        changed = true;
      }
      if (next.dark && isThemeName(next.dark) && next.dark !== pair.dark) {
        pair = { ...pair, dark: next.dark };
        safeSet(STORAGE_PAIR_DARK_KEY, next.dark);
        changed = true;
      }
      applyThemeAttrs(activeTheme());
      if (changed) notify();
    },
    setMode(next) {
      if (!isMode(next)) return;
      if (next === "manual" && mode === "system") {
        const currentTheme = activeTheme();
        if (currentTheme) {
          name = currentTheme.name;
          pref = currentTheme.type;
          safeSet(STORAGE_NAME_KEY, name);
          safeSet(STORAGE_KEY, pref);
        }
      }
      mode = next;
      safeSet(STORAGE_MODE_KEY, next);
      applyThemeAttrs(activeTheme());
      notify();
    },
    list() {
      return THEMES;
    },
    applyCustomTheme(theme) {
      if (typeof document === "undefined") return;
      const root = document.documentElement;

      lastAppliedType = theme.type;
      root.setAttribute("data-theme", theme.type);
      root.setAttribute("data-theme-name", theme.name);
      if (document.body) {
        document.body.setAttribute("data-theme", theme.type);
        document.body.setAttribute("data-theme-name", theme.name);
        document.body.setAttribute("data-vscode-theme-name", theme.label || theme.name);
      }

      const uiTheme = theme.type === "dark" ? ThemeTypeSelector.VS_DARK : ThemeTypeSelector.VS;
      const colors: Record<string, string> = {};
      for (const [k, v] of Object.entries(theme.vars)) {
        if (k.startsWith("--vscode-")) {
          colors[k.slice("--vscode-".length).replace(/-/g, ".")] = v;
        }
      }
      const themeData = ColorThemeData.fromJsonText(
        JSON.stringify({ name: theme.label || theme.name, colors }),
        theme.name,
        theme.label || theme.name,
        uiTheme,
      );
      applyWorkbenchColorTheme(themeData);

      for (let i = root.style.length - 1; i >= 0; i--) {
        const prop = root.style.item(i);
        if (prop.startsWith("--wb-")) root.style.removeProperty(prop);
      }
      for (const [k, v] of Object.entries(theme.vars)) {
        if (!k.startsWith("--vscode-")) root.style.setProperty(k, v);
      }

      try {
        window.localStorage.setItem("app.theme.custom.active", theme.name);
      } catch {
        // ignore storage errors
      }
      requestAnimationFrame(() => syncNativeTitleBarOverlay(theme.type));
      notify();
    },

    syncDocument() {
      applyThemeAttrs(activeTheme());
    },
  };

  lastAppliedType = activeTheme()?.type ?? null;
  applyThemeAttrs(activeTheme());

  const onCompatFlip: CompatListener = (type) => {
    if (activeTheme()?.type === type) return;
    const nextName = type === "dark" ? pair.dark : pair.light;
    name = nextName;
    safeSet(STORAGE_NAME_KEY, nextName);
    mode = "manual";
    safeSet(STORAGE_MODE_KEY, "manual");
    applyThemeAttrs(getThemeByName(nextName));
    notify();
  };
  compatListeners.add(onCompatFlip);
  installCompatObserver();

  return Object.assign(service, {
    __theme: () => activeTheme(),
  });
}
