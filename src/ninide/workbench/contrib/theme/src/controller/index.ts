/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { SlotMap } from "@ninide/ui-slots";
import type { ThemeName, ThemeDefinition, ThemeType } from "./themes";
import type { ThemeMode, ThemePreference, ThemeService } from "./themeStore";

export type { ThemeName, ThemeDefinition, ThemeType } from "./themes";
export {
  THEMES,
  BASE_FONT_STACK,
  BASE_MONO_STACK,
  expandFontRefs,
  getThemeByName,
  resolveThemeFontTokens,
  resolveThemeVars,
  resolveVars,
  themesByType,
} from "./themes";
export type { ThemeMode, ThemePreference, ThemeService } from "./themeStore";
export {
  initDisplayPreferences,
  getDensity,
  setDensity,
  getReduceMotion,
  setReduceMotion,
  DENSITY_LABELS,
  type DensityName,
} from "./densityStore";
export {
  createThemeStore,
  getStoredThemeName,
  getStoredThemeMode,
  getStoredThemePair,
  type ThemeStoreInternal,
} from "./themeStore";

export type Theme = "light" | "dark" | "system";

export interface ThemeSettingsSnapshot {
  mode: ThemeMode;
  preference: ThemePreference;
  currentName: ThemeName;
  pair: { light: ThemeName; dark: ThemeName };
}

export { ThemePicker } from "../components/ThemePicker";
export { ThemeInitializer } from "../components/ThemeInitializer";
export { ThemeCard } from "../components/ThemeCard";
export {
  ThemeStudio,
  parseOklch,
  formatOklch,
  readCustomThemes,
  writeCustomThemes,
  applyCustomVars,
} from "../components/ThemeStudio";
export type { ThemeStudioProps, CustomTheme, OkLChValue } from "../components/ThemeStudio";

declare module "@ninide/ui-slots" {
  interface UiRuntimeContext {

    theme: ThemeService;
  }
  interface SlotMap {
     
    "settings.appearance.theme": {
      kind: "single";
      scope: "root";
      owner: { currentTheme: Theme };
    };
  }
  interface GlobalStandardProps {
    useTheme(): ThemeService;
  }
}

declare module "@ninide/cordis" {
  interface Context {
    theme: ThemeService;
  }
}
