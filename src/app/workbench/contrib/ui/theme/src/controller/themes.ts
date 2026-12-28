/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's theme registry & extensions/theme-defaults at
 *  3c3f56db86a4034c108ae3642c8a58173d31b1ae.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/app/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import { asCssVariableName, getColorRegistry } from "../../../../../../platform/workspace/theme/common/colorRegistry.js";
import { isDark } from "../../../../../../platform/workspace/theme/common/theme.js";
import { ColorThemeData } from "../../../../../services/themes/common/colorThemeData.js";
import { loadVSCodeColorTheme } from "../../../../../services/themes/browser/workbenchThemeService.js";

export type ThemeName =
  | "app"
  | "app-dark"
  | "light-plus"
  | "dark-plus"
  | "light-vs"
  | "dark-vs"
  | "light-2026"
  | "dark-2026"
  | "hc-light"
  | "hc-black";

export type ThemeType = "dark" | "light";

export interface ThemeDefinition {
  name: ThemeName;
  vscodeId: string;
  label: string;
  type: ThemeType;
  font?: string;
  headingFont?: string;
  accent: string;
  vars: Record<string, string>;
}

const VSCODE_THEME_ALIASES: ReadonlyArray<{ name: ThemeName; vscodeId: string }> = [
  { name: "app", vscodeId: "Light Modern" },
  { name: "app-dark", vscodeId: "Dark Modern" },
  { name: "light-plus", vscodeId: "Light+" },
  { name: "dark-plus", vscodeId: "Dark+" },
  { name: "light-vs", vscodeId: "Visual Studio Light" },
  { name: "dark-vs", vscodeId: "Visual Studio Dark" },
  { name: "light-2026", vscodeId: "Light 2026" },
  { name: "dark-2026", vscodeId: "Dark 2026" },
  { name: "hc-light", vscodeId: "Default High Contrast Light" },
  { name: "hc-black", vscodeId: "Default High Contrast" },
];

const LEGACY_LIGHT_NAMES = new Set(["white", "github", "solarized-light", "daylight"]);

export const BASE_FONT_STACK = '"Segoe WPC", "Segoe UI", -apple-system, BlinkMacSystemFont, sans-serif';
export const BASE_MONO_STACK = 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace';

function buildDefinition(name: ThemeName, vscodeId: string): ThemeDefinition {
  const data = loadVSCodeColorTheme(vscodeId);
  const type: ThemeType = data && isDark(data.type) ? "dark" : "light";
  const accentColor =
    data?.getColor("focusBorder") ??
    data?.getColor("button.background");
  return {
    name,
    vscodeId,
    label: data?.label ?? vscodeId,
    type,
    accent: accentColor ? accentColor.toString() : type === "dark" ? "#0078d4" : "#005fb8",
    vars: {},
  };
}

export const THEMES: ReadonlyArray<ThemeDefinition> = VSCODE_THEME_ALIASES.map((entry) =>
  buildDefinition(entry.name, entry.vscodeId),
);

export function getLegacyThemeType(name: string | null | undefined): ThemeType | null {
  if (!name) return null;
  const known = getThemeByName(name);
  if (known) return known.type;
  return LEGACY_LIGHT_NAMES.has(name) ? "light" : "dark";
}

export const DEFAULT_DARK_THEME: ThemeName = "app-dark";
export const DEFAULT_LIGHT_THEME: ThemeName = "app";
export const DEFAULT_THEME_PAIR: { light: ThemeName; dark: ThemeName } = {
  light: DEFAULT_LIGHT_THEME,
  dark: DEFAULT_DARK_THEME,
};

export function getThemeByName(name: string | null | undefined): ThemeDefinition | null {
  if (!name) return null;
  return (
    THEMES.find((t) => t.name === name || t.vscodeId.toLowerCase() === name.toLowerCase()) ??
    null
  );
}

export function getThemeColorData(name: ThemeName | string | null | undefined): ColorThemeData | undefined {
  if (!name) return undefined;
  const def = getThemeByName(name);
  return loadVSCodeColorTheme(def ? def.vscodeId : name);
}

export function themesByType(type: ThemeType): ThemeDefinition[] {
  return THEMES.filter((t) => t.type === type);
}

export function resolveVars(name: ThemeName): Record<string, string> {
  const data = getThemeColorData(name);
  if (!data) return {};
  const vars: Record<string, string> = {};
  for (const item of getColorRegistry().getColors()) {
    const color = data.getColor(item.id, true);
    if (color) vars[asCssVariableName(item.id)] = color.toString();
  }
  for (const id of data.getColorMapKeys()) {
    const cssName = asCssVariableName(id);
    if (!(cssName in vars)) {
      const color = data.getColor(id, false);
      if (color) vars[cssName] = color.toString();
    }
  }
  return vars;
}

export function expandFontRefs(value: string | undefined): string | null {
  if (!value) return null;
  const expanded = value
    .replace(/var\(\s*--wb-font-mono\s*(?:,[^)]*)?\)/g, BASE_MONO_STACK)
    .replace(/var\(\s*--wb-font\s*(?:,[^)]*)?\)/g, BASE_FONT_STACK)
    .trim();
  return expanded.length > 0 ? expanded : null;
}

export function resolveThemeFontTokens(
  theme: ThemeDefinition | null | undefined,
): Record<string, string> {
  if (!theme) return {};
  return { "--wb-font": BASE_FONT_STACK, "--wb-font-heading": BASE_FONT_STACK };
}

export function resolveThemeVars(
  name: ThemeName | string | null | undefined,
): Record<string, string> {
  if (!name) return {};
  const theme = getThemeByName(name);
  if (!theme) return {};
  return resolveVars(theme.name);
}
