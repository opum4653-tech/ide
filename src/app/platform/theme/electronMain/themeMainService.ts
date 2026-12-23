/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/vs/platform/theme/electron-main/themeMainService.ts.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/app/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import * as Json from "jsonc-parser";
import darkModernRaw from "../../../workbench/services/themes/common/vscodeThemeDefaults/themes/dark_modern.json?raw";
import lightModernRaw from "../../../workbench/services/themes/common/vscodeThemeDefaults/themes/light_modern.json?raw";

export interface IWindowThemeColors {
  readonly backgroundColor: string;
  readonly surfaceColor: string;
  readonly titleBarBackground: string;
  readonly symbolColor: string;
  readonly foregroundColor: string;
  readonly mutedColor: string;
  readonly borderColor: string;
  readonly transparent: string;
}

type ThemeJson = { readonly colors?: Record<string, string> };

function parseThemeJson(raw: string): ThemeJson {
  return (Json.parse(raw) as ThemeJson) ?? {};
}

function readToken(theme: ThemeJson, key: string, fallbackKey: string): string {
  return theme.colors?.[key] ?? theme.colors?.[fallbackKey] ?? "";
}

const darkModernTheme = parseThemeJson(darkModernRaw);
const lightModernTheme = parseThemeJson(lightModernRaw);

const DARK_COLORS: IWindowThemeColors = {
  backgroundColor: readToken(darkModernTheme, "editor.background", "panel.background"),
  surfaceColor: readToken(darkModernTheme, "editorWidget.background", "sideBar.background"),
  titleBarBackground: readToken(darkModernTheme, "editor.background", "sideBar.background"),
  symbolColor: readToken(darkModernTheme, "statusBar.foreground", "foreground"),
  foregroundColor: readToken(darkModernTheme, "foreground", "editor.foreground"),
  mutedColor: readToken(darkModernTheme, "descriptionForeground", "statusBar.foreground"),
  borderColor: readToken(darkModernTheme, "panel.border", "sideBar.border"),
  transparent: readToken(darkModernTheme, "button.secondaryBackground", "editor.background"),
};

const LIGHT_COLORS: IWindowThemeColors = {
  backgroundColor: readToken(lightModernTheme, "editor.background", "panel.background"),
  surfaceColor: readToken(lightModernTheme, "notificationCenterHeader.background", "editor.background"),
  titleBarBackground: readToken(lightModernTheme, "editor.background", "sideBar.background"),
  symbolColor: readToken(lightModernTheme, "badge.foreground", "foreground"),
  foregroundColor: readToken(lightModernTheme, "foreground", "editor.foreground"),
  mutedColor: readToken(lightModernTheme, "descriptionForeground", "foreground"),
  borderColor: readToken(lightModernTheme, "panel.border", "sideBar.border"),
  transparent: DARK_COLORS.transparent,
};

export function getWindowThemeColors(isDark = true): IWindowThemeColors {
  return isDark ? DARK_COLORS : LIGHT_COLORS;
}
