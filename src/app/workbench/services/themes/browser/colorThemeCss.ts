/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/vs/workbench/services/themes/browser/colorThemeCss.ts at
 *  3c3f56db86a4034c108ae3642c8a58173d31b1ae.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/app/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import { asCssVariableName, getColorRegistry } from "../../../../platform/workspace/theme/common/colorRegistry.js";
import type { ICssStyleCollector, IColorTheme, IThemingParticipant } from "../../../../platform/workspace/theme/common/themeService.js";
import type { ColorThemeData } from "../common/colorThemeData.js";

export class CSSValue {
  constructor(readonly code: string) {}
}

/**
 * Generates CSS content (variables + theming participant rules) for a color theme.
 * Mirrors VS Code's `generateColorThemeCSS` without custom theme rules.
 */
export function generateColorThemeCSS(
  theme: IColorTheme,
  scopeSelector: string,
  themingParticipants?: readonly IThemingParticipant[],
  environmentService?: unknown,
): CSSValue {
  const cssRules = new Set<string>();
  const ruleCollector: ICssStyleCollector = {
    addRule: (rule: string) => {
      if (!cssRules.has(rule)) {
        cssRules.add(rule);
      }
    },
  };

  ruleCollector.addRule(`${scopeSelector} { forced-color-adjust: none; }`);

  if (themingParticipants) {
    for (const participant of themingParticipants) {
      participant(theme, ruleCollector, environmentService);
    }
  }

  const emittedIds = new Set<string>();
  const variables: string[] = [];

  for (const item of getColorRegistry().getColors()) {
    const color = theme.getColor(item.id, true);
    if (color) {
      emittedIds.add(item.id);
      variables.push(`${asCssVariableName(item.id)}: ${color.toString()};`);
    }
  }

  // Also emit every additional token defined directly inside the loaded VS Code JSON theme
  if ("getColorMapKeys" in theme && typeof (theme as ColorThemeData).getColorMapKeys === "function") {
    for (const id of (theme as ColorThemeData).getColorMapKeys()) {
      if (emittedIds.has(id)) continue;
      const color = theme.getColor(id, false);
      if (color) {
        emittedIds.add(id);
        variables.push(`${asCssVariableName(id)}: ${color.toString()};`);
      }
    }
  }

  ruleCollector.addRule(`${scopeSelector} {\n  ${variables.join("\n  ")}\n}`);

  return new CSSValue([...cssRules].join("\n"));
}
