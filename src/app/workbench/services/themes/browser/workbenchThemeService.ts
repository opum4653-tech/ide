/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/vs/workbench/services/themes/browser/workbenchThemeService.ts at
 *  3c3f56db86a4034c108ae3642c8a58173d31b1ae.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/app/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import "../../../../workbench/common/theme.js";
import { registerColors as registerTerminalColors } from "../../../../workbench/contrib/terminal/common/terminalColorRegistry.js";
import { ThemeTypeSelector } from "../../../../platform/workspace/theme/common/theme.js";
import {
  BUILTIN_VSCODE_THEME_CONTRIBUTIONS,
  ColorThemeData,
  getBuiltinVSCodeTheme,
  type IThemeExtensionContribution,
} from "../common/colorThemeData.js";
import { generateColorThemeCSS } from "./colorThemeCss.js";

registerTerminalColors();

const COLOR_THEME_STYLE_CLASS = "contributedColorTheme";

function getPlatformClass(): "windows" | "mac" | "linux" {
  if (typeof navigator === "undefined") return "windows";
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes("mac")) return "mac";
  if (ua.includes("linux")) return "linux";
  return "windows";
}

function applyRules(styleSheetContent: string, rulesClassName: string): void {
  if (typeof document === "undefined" || !document.head) return;
  let styleElement = document.head.querySelector<HTMLStyleElement>(`style.${rulesClassName}`);
  if (!styleElement) {
    styleElement = document.createElement("style");
    styleElement.type = "text/css";
    styleElement.className = rulesClassName;
    document.head.appendChild(styleElement);
  }
  styleElement.textContent = styleSheetContent;
}

const BASE_THEME_CLASSES = [
  ThemeTypeSelector.VS,
  ThemeTypeSelector.VS_DARK,
  ThemeTypeSelector.HC_BLACK,
  ThemeTypeSelector.HC_LIGHT,
];

let lastAppliedThemeClasses: string[] = [];

export function getPlatformThemeClass(): "windows" | "mac" | "linux" {
  return getPlatformClass();
}

export function listBuiltinVSCodeThemes(): ReadonlyArray<IThemeExtensionContribution> {
  return BUILTIN_VSCODE_THEME_CONTRIBUTIONS;
}

export function loadVSCodeColorTheme(idOrAlias: string): ColorThemeData | undefined {
  return getBuiltinVSCodeTheme(idOrAlias);
}

/**
 * Mirrors VS Code's `WorkbenchThemeService.applyTheme` + `updateDynamicCSSRules`:
 * emits `<style class="contributedColorTheme">` with `--vscode-*` CSS variables
 * and applies VS Code's base theme and platform classes.
 */
export function applyWorkbenchColorTheme(theme: ColorThemeData): void {
  if (typeof document === "undefined") return;

  const css = generateColorThemeCSS(theme, ":root, .monaco-workbench");
  applyRules(css.code, COLOR_THEME_STYLE_CLASS);

  const platformClass = getPlatformClass();
  const targets = [document.documentElement, document.body].filter(Boolean) as HTMLElement[];

  for (const el of targets) {
    el.classList.add("monaco-workbench", platformClass);
    el.classList.remove(...lastAppliedThemeClasses, ...BASE_THEME_CLASSES);
    el.classList.add(...theme.classNames);
  }
  lastAppliedThemeClasses = [...theme.classNames];
}
