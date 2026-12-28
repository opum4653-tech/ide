/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/vs/workbench/services/themes/common/colorThemeData.ts at
 *  3c3f56db86a4034c108ae3642c8a58173d31b1ae.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/app/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import { Color } from "../../../../base/common/color.js";
import * as Json from "jsonc-parser";
import {
  Extensions as ColorRegistryExtensions,
  type ColorIdentifier,
  type IColorRegistry,
  DEFAULT_COLOR_CONFIG_VALUE,
} from "../../../../platform/workspace/theme/common/colorRegistry.js";
import { Registry } from "../../../../platform/environment/common/registry.js";
import { ColorScheme, ThemeTypeSelector } from "../../../../platform/workspace/theme/common/theme.js";
import type { IColorTheme } from "../../../../platform/workspace/theme/common/themeService.js";
import themeDefaultsManifest from "./vscodeThemeDefaults/manifest.json";
import themeDefaultsNls from "./vscodeThemeDefaults/manifest.nls.json";
import dark2026Raw from "./vscodeThemeDefaults/themes/2026-dark.json?raw";
import light2026Raw from "./vscodeThemeDefaults/themes/2026-light.json?raw";
import darkModernRaw from "./vscodeThemeDefaults/themes/dark_modern.json?raw";
import darkPlusRaw from "./vscodeThemeDefaults/themes/dark_plus.json?raw";
import darkVsRaw from "./vscodeThemeDefaults/themes/dark_vs.json?raw";
import hcBlackRaw from "./vscodeThemeDefaults/themes/hc_black.json?raw";
import hcLightRaw from "./vscodeThemeDefaults/themes/hc_light.json?raw";
import lightModernRaw from "./vscodeThemeDefaults/themes/light_modern.json?raw";
import lightPlusRaw from "./vscodeThemeDefaults/themes/light_plus.json?raw";
import lightVsRaw from "./vscodeThemeDefaults/themes/light_vs.json?raw";

const colorRegistry = Registry.as<IColorRegistry>(ColorRegistryExtensions.ColorContribution);

const RAW_THEME_FILES: Record<string, string> = {
  "./themes/2026-dark.json": dark2026Raw,
  "./themes/2026-light.json": light2026Raw,
  "./themes/dark_modern.json": darkModernRaw,
  "./themes/dark_plus.json": darkPlusRaw,
  "./themes/dark_vs.json": darkVsRaw,
  "./themes/hc_black.json": hcBlackRaw,
  "./themes/hc_light.json": hcLightRaw,
  "./themes/light_modern.json": lightModernRaw,
  "./themes/light_plus.json": lightPlusRaw,
  "./themes/light_vs.json": lightVsRaw,
};

export interface IColorMap {
  [id: string]: Color;
}

export interface IThemeExtensionContribution {
  id: string;
  label: string;
  uiTheme: ThemeTypeSelector;
  path: string;
}

interface ParsedVSCodeThemeDocument {
  name?: string;
  include?: string;
  colors?: Record<string, unknown>;
  tokenColors?: unknown[];
  semanticHighlighting?: boolean;
}

function resolveNlsLabel(rawLabel: string): string {
  const m = rawLabel.match(/^%(.+)%$/);
  if (!m) return rawLabel;
  const key = m[1] as keyof typeof themeDefaultsNls;
  return typeof themeDefaultsNls[key] === "string" ? themeDefaultsNls[key] : rawLabel;
}

export const BUILTIN_VSCODE_THEME_CONTRIBUTIONS: ReadonlyArray<IThemeExtensionContribution> =
  themeDefaultsManifest.contributes.themes.map((entry) => ({
    id: entry.id,
    label: resolveNlsLabel(entry.label),
    uiTheme: entry.uiTheme as ThemeTypeSelector,
    path: entry.path,
  }));

export class ColorThemeData implements IColorTheme {
  readonly id: string;
  readonly label: string;
  readonly settingsId: string;
  isLoaded = false;
  readonly semanticHighlighting = false;

  private colorMap: IColorMap = {};
  private customColorMap: Record<string, Color | typeof DEFAULT_COLOR_CONFIG_VALUE> = {};

  constructor(id: string, label: string, settingsId: string) {
    this.id = id;
    this.label = label;
    this.settingsId = settingsId;
  }

  get classNames(): string[] {
    return this.id.split(" ");
  }

  get themeTypeSelector(): ThemeTypeSelector {
    return this.classNames[0] as ThemeTypeSelector;
  }

  get type(): ColorScheme {
    switch (this.themeTypeSelector) {
      case ThemeTypeSelector.VS:
        return ColorScheme.LIGHT;
      case ThemeTypeSelector.HC_BLACK:
        return ColorScheme.HIGH_CONTRAST_DARK;
      case ThemeTypeSelector.HC_LIGHT:
        return ColorScheme.HIGH_CONTRAST_LIGHT;
      default:
        return ColorScheme.DARK;
    }
  }

  defines(colorId: ColorIdentifier): boolean {
    const customColor = this.customColorMap[colorId];
    if (customColor instanceof Color) return true;
    return customColor === undefined && Object.prototype.hasOwnProperty.call(this.colorMap, colorId);
  }

  getColor(colorId: ColorIdentifier, useDefault?: boolean): Color | undefined {
    const customColor = this.customColorMap[colorId];
    if (customColor instanceof Color) {
      return customColor;
    }
    if (customColor === undefined) {
      const color = this.colorMap[colorId];
      if (color !== undefined) {
        return color;
      }
    }
    if (useDefault !== false) {
      return this.getDefault(colorId);
    }
    return undefined;
  }

  getDefault(colorId: ColorIdentifier): Color | undefined {
    return colorRegistry.resolveDefaultColor(colorId, this);
  }

  getColorMapKeys(): string[] {
    return Object.keys(this.colorMap);
  }

  private _loadDocument(rawText: string, visitedPaths: Set<string>): void {
    const errors: Json.ParseError[] = [];
    const doc = Json.parse(rawText, errors) as ParsedVSCodeThemeDocument | undefined;
    if (!doc || typeof doc !== "object") return;

    if (typeof doc.include === "string") {
      const includePath = doc.include.startsWith("./")
        ? `./themes/${doc.include.slice(2)}`
        : doc.include;
      if (!visitedPaths.has(includePath) && RAW_THEME_FILES[includePath]) {
        visitedPaths.add(includePath);
        this._loadDocument(RAW_THEME_FILES[includePath], visitedPaths);
      }
    }

    if (doc.colors && typeof doc.colors === "object") {
      for (const [colorId, colorHex] of Object.entries(doc.colors)) {
        if (typeof colorHex === "string" && colorHex.trim().length > 0) {
          try {
            const color = Color.fromHex(colorHex.trim());
            if (color) {
              this.colorMap[colorId] = color;
            }
          } catch {
            // Skip invalid color values identically to VS Code ColorThemeData
          }
        }
      }
    }
  }

  static fromBuiltinContribution(contribution: IThemeExtensionContribution): ColorThemeData {
    const selector = contribution.path.replace(/[^a-zA-Z0-9_-]+/g, "-");
    const theme = new ColorThemeData(
      `${contribution.uiTheme} vscode-theme-defaults${selector}`,
      contribution.label,
      contribution.id,
    );
    const raw = RAW_THEME_FILES[contribution.path];
    if (raw) {
      theme._loadDocument(raw, new Set([contribution.path]));
      theme.isLoaded = true;
    }
    return theme;
  }

  static fromJsonText(
    rawJsonText: string,
    settingsId: string,
    label: string,
    uiTheme: ThemeTypeSelector,
  ): ColorThemeData {
    const theme = new ColorThemeData(`${uiTheme} custom-${settingsId}`, label, settingsId);
    theme._loadDocument(rawJsonText, new Set());
    theme.isLoaded = true;
    return theme;
  }
}

const loadedBuiltinCache = new Map<string, ColorThemeData>();

export function getBuiltinVSCodeTheme(idOrAlias: string): ColorThemeData | undefined {
  const normalizedId =
    idOrAlias === "app"
      ? "Light Modern"
      : idOrAlias === "app-dark"
        ? "Dark Modern"
        : idOrAlias;

  const cached = loadedBuiltinCache.get(normalizedId);
  if (cached) return cached;

  const contribution = BUILTIN_VSCODE_THEME_CONTRIBUTIONS.find(
    (entry) =>
      entry.id.toLowerCase() === normalizedId.toLowerCase() ||
      entry.label.toLowerCase() === normalizedId.toLowerCase(),
  );
  if (!contribution) return undefined;

  const data = ColorThemeData.fromBuiltinContribution(contribution);
  loadedBuiltinCache.set(normalizedId, data);
  return data;
}
