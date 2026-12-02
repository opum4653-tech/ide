/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/vs/platform/theme/common/themeService.ts at
 *  3c3f56db86a4034c108ae3642c8a58173d31b1ae.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/ninide/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import type { Color } from "../../../base/common/color.js";
import type { ColorIdentifier } from "./colorUtils.js";
import { ColorScheme, ThemeTypeSelector } from "./theme.js";

export function getThemeTypeSelector(type: ColorScheme): ThemeTypeSelector {
  switch (type) {
    case ColorScheme.DARK:
      return ThemeTypeSelector.VS_DARK;
    case ColorScheme.HIGH_CONTRAST_DARK:
      return ThemeTypeSelector.HC_BLACK;
    case ColorScheme.HIGH_CONTRAST_LIGHT:
      return ThemeTypeSelector.HC_LIGHT;
    default:
      return ThemeTypeSelector.VS;
  }
}

export interface IColorTheme {
  readonly type: ColorScheme;
  readonly label: string;
  getColor(color: ColorIdentifier, useDefault?: boolean): Color | undefined;
  defines(color: ColorIdentifier): boolean;
}

export interface ICssStyleCollector {
  addRule(rule: string): void;
}

export type IThemingParticipant = (
  theme: IColorTheme,
  collector: ICssStyleCollector,
  environmentService?: unknown,
) => void;
