/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type ComputerUseCursorThemeId =
  | "ninsorAgent"
  | "windowsDefault"
  | "windowsBlack"
  | "windowsInverted"
  | "windowsExtraLarge"
  | "precisionCrosshair"
  | "pointingHand";

export interface CursorShapeDescriptor {
  kind: "path" | "circle";
  d?: string;
  cx?: number;
  cy?: number;
  r?: number;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  strokeLinecap?: "round" | "butt" | "square";
  strokeLinejoin?: "round" | "miter" | "bevel";
}

export interface ComputerUseCursorTheme {
  id: ComputerUseCursorThemeId;
  label: string;
  description: string;
  width: number;
  height: number;
  viewBox: string;
  hotspotX: number;
  hotspotY: number;
  shapes: readonly CursorShapeDescriptor[];
}

export const DEFAULT_COMPUTER_USE_CURSOR_THEME: ComputerUseCursorThemeId = "ninsorAgent";

export const COMPUTER_USE_CURSOR_THEMES: readonly ComputerUseCursorTheme[] = [
  {
    id: "ninsorAgent",
    label: "Agent Pointer (Default)",
    description: "Signature dual-tone agent pointer with core status dot",
    width: 24,
    height: 28,
    viewBox: "0 0 24 28",
    hotspotX: 2,
    hotspotY: 2,
    shapes: [
      {
        kind: "path",
        d: "M2 2L2 21L7.2 16.2L11.2 24.4L14.2 23L10.2 14.8L17.8 14.8L2 2Z",
        fill: "var(--wb-brand)",
        stroke: "var(--wb-palette-white-100)",
        strokeWidth: 1.7,
        strokeLinejoin: "round",
      },
      {
        kind: "circle",
        cx: 7,
        cy: 11,
        r: 1.8,
        fill: "var(--wb-palette-white-100)",
      },
    ],
  },
  {
    id: "windowsDefault",
    label: "Windows Default",
    description: "Classic crisp white Windows pointer with black outline",
    width: 22,
    height: 26,
    viewBox: "0 0 22 26",
    hotspotX: 2,
    hotspotY: 2,
    shapes: [
      {
        kind: "path",
        d: "M2 2L2 20.5L6.8 15.8L10.3 23.2L13.1 21.8L9.6 14.5L16.5 14.5L2 2Z",
        fill: "var(--wb-palette-white-100)",
        stroke: "var(--wb-palette-black-100)",
        strokeWidth: 1.5,
        strokeLinejoin: "round",
      },
    ],
  },
  {
    id: "windowsBlack",
    label: "Windows Black",
    description: "Solid dark Windows pointer with crisp white border",
    width: 22,
    height: 26,
    viewBox: "0 0 22 26",
    hotspotX: 2,
    hotspotY: 2,
    shapes: [
      {
        kind: "path",
        d: "M2 2L2 20.5L6.8 15.8L10.3 23.2L13.1 21.8L9.6 14.5L16.5 14.5L2 2Z",
        fill: "var(--wb-palette-black-100)",
        stroke: "var(--wb-palette-white-100)",
        strokeWidth: 1.6,
        strokeLinejoin: "round",
      },
    ],
  },
  {
    id: "windowsInverted",
    label: "Windows Inverted",
    description: "Theme-adaptive high-contrast pointer matching light and dark surfaces",
    width: 22,
    height: 26,
    viewBox: "0 0 22 26",
    hotspotX: 2,
    hotspotY: 2,
    shapes: [
      {
        kind: "path",
        d: "M2 2L2 20.5L6.8 15.8L10.3 23.2L13.1 21.8L9.6 14.5L16.5 14.5L2 2Z",
        fill: "var(--wb-text-strong)",
        stroke: "var(--wb-bg-primary)",
        strokeWidth: 1.8,
        strokeLinejoin: "round",
      },
    ],
  },
  {
    id: "windowsExtraLarge",
    label: "Windows Extra Large",
    description: "Enlarged high-visibility pointer for multi-monitor & HiDPI screens",
    width: 30,
    height: 36,
    viewBox: "0 0 22 26",
    hotspotX: 3,
    hotspotY: 3,
    shapes: [
      {
        kind: "path",
        d: "M2 2L2 20.5L6.8 15.8L10.3 23.2L13.1 21.8L9.6 14.5L16.5 14.5L2 2Z",
        fill: "var(--wb-palette-white-100)",
        stroke: "var(--wb-palette-black-100)",
        strokeWidth: 1.4,
        strokeLinejoin: "round",
      },
    ],
  },
  {
    id: "precisionCrosshair",
    label: "Precision Crosshair",
    description: "Targeted Windows precision reticle for exact UI coordinates",
    width: 24,
    height: 24,
    viewBox: "0 0 24 24",
    hotspotX: 12,
    hotspotY: 12,
    shapes: [
      {
        kind: "path",
        d: "M12 2V9M12 15V22M2 12H9M15 12H22",
        fill: "none",
        stroke: "var(--wb-palette-black-100)",
        strokeWidth: 3.2,
        strokeLinecap: "round",
      },
      {
        kind: "path",
        d: "M12 2V9M12 15V22M2 12H9M15 12H22",
        fill: "none",
        stroke: "var(--wb-palette-white-100)",
        strokeWidth: 1.5,
        strokeLinecap: "round",
      },
      {
        kind: "circle",
        cx: 12,
        cy: 12,
        r: 2,
        fill: "var(--wb-brand)",
      },
    ],
  },
  {
    id: "pointingHand",
    label: "Windows Link Hand",
    description: "Classic pointing hand cursor for buttons and interactive controls",
    width: 24,
    height: 26,
    viewBox: "0 0 24 26",
    hotspotX: 9,
    hotspotY: 2,
    shapes: [
      {
        kind: "path",
        d: "M9 2.5C9 1.7 10.6 1.7 10.6 2.5V11H12.2V9.4C12.2 8.7 13.8 8.7 13.8 9.4V11.3H15.4V10C15.4 9.3 17 9.3 17 10V11.8H18.4C19.2 11.8 19.6 12.4 19.6 13.2V17.4C19.6 20.6 17.3 23.2 14.1 23.2H11.2C8.9 23.2 7.2 21.8 6 19.7L3.7 15.6C3.2 14.7 4.4 13.6 5.4 14.2L7.8 15.8V2.5H9Z",
        fill: "var(--wb-palette-white-100)",
        stroke: "var(--wb-palette-black-100)",
        strokeWidth: 1.5,
        strokeLinejoin: "round",
      },
    ],
  },
];

const THEME_BY_ID = new Map<string, ComputerUseCursorTheme>(
  COMPUTER_USE_CURSOR_THEMES.map((t) => [t.id, t]),
);

export function isComputerUseCursorThemeId(value: unknown): value is ComputerUseCursorThemeId {
  return typeof value === "string" && THEME_BY_ID.has(value);
}

export function getComputerUseCursorTheme(
  id?: string | null,
): ComputerUseCursorTheme {
  if (id && THEME_BY_ID.has(id)) {
    return THEME_BY_ID.get(id)!;
  }
  return COMPUTER_USE_CURSOR_THEMES[0]!;
}
