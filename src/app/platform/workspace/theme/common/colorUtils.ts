/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/vs/platform/theme/common/colorUtils.ts at
 *  3c3f56db86a4034c108ae3642c8a58173d31b1ae.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/app/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import { assertNever } from "../../../../base/common/assert.js";
import { Color, RGBA } from "../../../../base/common/color.js";
import { Emitter, type Event } from "../../../../base/common/event.js";
import { Disposable } from "../../../../base/common/lifecycle.js";
import * as nls from "../../../../nls.js";
import * as platform from "../../../environment/common/registry.js";
import type { IColorTheme } from "./themeService.js";

export type ColorIdentifier = string;

export interface ColorContribution {
  readonly id: ColorIdentifier;
  readonly description: string;
  readonly defaults: ColorDefaults | ColorValue | null;
  readonly needsTransparency: boolean;
  readonly deprecationMessage: string | undefined;
}

/**
 * Returns the css variable name for the given color identifier. Dots (`.`) are replaced with hyphens (`-`) and
 * everything is prefixed with `--vscode-`.
 *
 * @sample `editorSuggestWidget.background` is `--vscode-editorSuggestWidget-background`.
 */
export function asCssVariableName(colorIdent: ColorIdentifier): string {
  return `--vscode-${colorIdent.replace(/\./g, "-")}`;
}

export function asCssVariable(color: ColorIdentifier): string {
  return `var(${asCssVariableName(color)})`;
}

export function asCssVariableWithDefault(color: ColorIdentifier, defaultCssValue: string): string {
  return `var(${asCssVariableName(color)}, ${defaultCssValue})`;
}

export const enum ColorTransformType {
  Darken,
  Lighten,
  Transparent,
  Opaque,
  OneOf,
  LessProminent,
  IfDefinedThenElse,
  Mix,
  Opacity,
}

export type ColorTransform =
  | { op: ColorTransformType.Darken; value: ColorValue; factor: number }
  | { op: ColorTransformType.Lighten; value: ColorValue; factor: number }
  | { op: ColorTransformType.Transparent; value: ColorValue; factor: number }
  | { op: ColorTransformType.Opacity; value: ColorValue; opacity: number }
  | { op: ColorTransformType.Opaque; value: ColorValue; background: ColorValue }
  | { op: ColorTransformType.OneOf; values: readonly ColorValue[] }
  | { op: ColorTransformType.LessProminent; value: ColorValue; background: ColorValue; factor: number; transparency: number }
  | { op: ColorTransformType.IfDefinedThenElse; if: ColorIdentifier; then: ColorValue; else: ColorValue }
  | { op: ColorTransformType.Mix; color: ColorValue; with: ColorValue; ratio?: number };

export interface ColorDefaults {
  light: ColorValue | null;
  dark: ColorValue | null;
  hcDark: ColorValue | null;
  hcLight: ColorValue | null;
}

export function isColorDefaults(value: unknown): value is ColorDefaults {
  return value !== null && typeof value === "object" && "light" in value && "dark" in value;
}

/**
 * A Color Value is either a color literal, a reference to another color or a derived color.
 */
export type ColorValue = Color | string | ColorIdentifier | ColorTransform;

export const Extensions = {
  ColorContribution: "base.contributions.colors",
};

export const DEFAULT_COLOR_CONFIG_VALUE = "default";

export interface IColorRegistry {
  readonly onDidChangeSchema: Event<void>;
  registerColor(id: string, defaults: ColorDefaults | ColorValue | null, description: string, needsTransparency?: boolean, deprecationMessage?: string): ColorIdentifier;
  deregisterColor(id: string): void;
  getColors(): ColorContribution[];
  resolveDefaultColor(id: ColorIdentifier, theme: IColorTheme): Color | undefined;
  updateDefaultColor(id: string, defaults: ColorDefaults | ColorValue | null): void;
  notifyThemeUpdate(theme: IColorTheme): void;
}

class ColorRegistry extends Disposable implements IColorRegistry {
  private readonly _onDidChangeSchema = this._register(new Emitter<void>());
  readonly onDidChangeSchema: Event<void> = this._onDidChangeSchema.event;

  private readonly colorsById: { [key: string]: ColorContribution } = {};

  public notifyThemeUpdate(_colorThemeData: IColorTheme): void {
    this._onDidChangeSchema.fire();
  }

  public registerColor(
    id: string,
    defaults: ColorDefaults | ColorValue | null,
    description: string,
    needsTransparency = false,
    deprecationMessage?: string,
  ): ColorIdentifier {
    this.colorsById[id] = { id, description, defaults, needsTransparency, deprecationMessage };
    this._onDidChangeSchema.fire();
    return id;
  }

  public updateDefaultColor(id: string, defaults: ColorDefaults | ColorValue | null): void {
    const existing = this.colorsById[id];
    if (existing) {
      this.colorsById[id] = { ...existing, defaults };
    }
  }

  public deregisterColor(id: string): void {
    delete this.colorsById[id];
    this._onDidChangeSchema.fire();
  }

  public getColors(): ColorContribution[] {
    return Object.keys(this.colorsById).map((id) => this.colorsById[id]);
  }

  public resolveDefaultColor(id: ColorIdentifier, theme: IColorTheme): Color | undefined {
    const colorDesc = this.colorsById[id];
    if (colorDesc?.defaults) {
      const colorValue = isColorDefaults(colorDesc.defaults)
        ? colorDesc.defaults[theme.type]
        : colorDesc.defaults;
      return resolveColorValue(colorValue, theme);
    }
    return undefined;
  }

  public override toString(): string {
    return Object.keys(this.colorsById)
      .sort()
      .map((k) => `- \`${k}\`: ${this.colorsById[k].description}`)
      .join("\n");
  }
}

const colorRegistry = new ColorRegistry();
platform.Registry.add(Extensions.ColorContribution, colorRegistry);

export function registerColor(
  id: string,
  defaults: ColorDefaults | ColorValue | null,
  description: string,
  needsTransparency?: boolean,
  deprecationMessage?: string,
): ColorIdentifier {
  return colorRegistry.registerColor(id, defaults, description, needsTransparency, deprecationMessage);
}

export function getColorRegistry(): IColorRegistry {
  return colorRegistry;
}

export function executeTransform(transform: ColorTransform, theme: IColorTheme): Color | undefined {
  switch (transform.op) {
    case ColorTransformType.Darken:
      return resolveColorValue(transform.value, theme)?.darken(transform.factor);
    case ColorTransformType.Lighten:
      return resolveColorValue(transform.value, theme)?.lighten(transform.factor);
    case ColorTransformType.Transparent:
      return resolveColorValue(transform.value, theme)?.transparent(transform.factor);
    case ColorTransformType.Opacity: {
      const rgba = resolveColorValue(transform.value, theme)?.rgba;
      return rgba ? new Color(new RGBA(rgba.r, rgba.g, rgba.b, transform.opacity)) : undefined;
    }
    case ColorTransformType.Mix: {
      const primaryColor = resolveColorValue(transform.color, theme) || Color.transparent;
      const otherColor = resolveColorValue(transform.with, theme) || Color.transparent;
      return primaryColor.mix(otherColor, transform.ratio);
    }
    case ColorTransformType.Opaque: {
      const backgroundColor = resolveColorValue(transform.background, theme);
      if (!backgroundColor) {
        return resolveColorValue(transform.value, theme);
      }
      return resolveColorValue(transform.value, theme)?.makeOpaque(backgroundColor);
    }
    case ColorTransformType.OneOf:
      for (const candidate of transform.values) {
        const color = resolveColorValue(candidate, theme);
        if (color) return color;
      }
      return undefined;
    case ColorTransformType.IfDefinedThenElse:
      return resolveColorValue(theme.defines(transform.if) ? transform.then : transform.else, theme);
    case ColorTransformType.LessProminent: {
      const from = resolveColorValue(transform.value, theme);
      if (!from) return undefined;
      const backgroundColor = resolveColorValue(transform.background, theme);
      if (!backgroundColor) {
        return from.transparent(transform.factor * transform.transparency);
      }
      return from.isDarkerThan(backgroundColor)
        ? Color.getLighterColor(from, backgroundColor, transform.factor).transparent(transform.transparency)
        : Color.getDarkerColor(from, backgroundColor, transform.factor).transparent(transform.transparency);
    }
    default:
      throw assertNever(transform);
  }
}

export function darken(colorValue: ColorValue, factor: number): ColorTransform {
  return { op: ColorTransformType.Darken, value: colorValue, factor };
}

export function lighten(colorValue: ColorValue, factor: number): ColorTransform {
  return { op: ColorTransformType.Lighten, value: colorValue, factor };
}

export function transparent(colorValue: ColorValue, factor: number): ColorTransform {
  return { op: ColorTransformType.Transparent, value: colorValue, factor };
}

export function withOpacity(colorValue: ColorValue, opacity: number): ColorTransform {
  return { op: ColorTransformType.Opacity, value: colorValue, opacity };
}

export function opaque(colorValue: ColorValue, background: ColorValue): ColorTransform {
  return { op: ColorTransformType.Opaque, value: colorValue, background };
}

export function oneOf(...colorValues: ColorValue[]): ColorTransform {
  return { op: ColorTransformType.OneOf, values: colorValues };
}

export function ifDefinedThenElse(ifArg: ColorIdentifier, thenArg: ColorValue, elseArg: ColorValue): ColorTransform {
  return { op: ColorTransformType.IfDefinedThenElse, if: ifArg, then: thenArg, else: elseArg };
}

export function lessProminent(colorValue: ColorValue, backgroundColorValue: ColorValue, factor: number, transparency: number): ColorTransform {
  return { op: ColorTransformType.LessProminent, value: colorValue, background: backgroundColorValue, factor, transparency };
}

export function mix(color: ColorValue, withColor: ColorValue, ratio?: number): ColorTransform {
  return { op: ColorTransformType.Mix, color, with: withColor, ratio };
}

export function resolveColorValue(colorValue: ColorValue | null, theme: IColorTheme): Color | undefined {
  if (colorValue === null) {
    return undefined;
  } else if (typeof colorValue === "string") {
    if (colorValue[0] === "#") {
      return Color.fromHex(colorValue);
    }
    return theme.getColor(colorValue);
  } else if (colorValue instanceof Color) {
    return colorValue;
  } else if (typeof colorValue === "object") {
    return executeTransform(colorValue, theme);
  }
  return undefined;
}
