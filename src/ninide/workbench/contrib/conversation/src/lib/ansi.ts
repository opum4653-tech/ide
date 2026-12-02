/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface AnsiStyle {
  bold?: boolean;
  dim?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
   
  color?: string;
   
  background?: string;
}

export interface AnsiSegment {
  text: string;
  style: AnsiStyle;
}

const PALETTE_16 = [
  "#000000", "#cd3131", "#0dbc79", "#e5e510", "#2472c8", "#bc3fbc", "#11a8cd", "#e5e5e5",
  "#666666", "#f14c4c", "#23d18b", "#f5f543", "#3b8eea", "#d670d6", "#29b8db", "#ffffff",
];

const ESC = "\x1b";

function color256(n: number): string {
  if (n < 16) return PALETTE_16[n];
  if (n >= 232) {
     
    const v = 8 + (n - 232) * 10;
    return `rgb(${v},${v},${v})`;
  }
   
  const i = n - 16;
  const r = Math.floor(i / 36);
  const g = Math.floor((i % 36) / 6);
  const b = i % 6;
  const scale = (c: number) => (c === 0 ? 0 : 55 + c * 40);
  return `rgb(${scale(r)},${scale(g)},${scale(b)})`;
}

export function hasAnsi(text: string): boolean {
  return text.includes(ESC);
}

function applySgr(style: AnsiStyle, params: number[]): AnsiStyle {
  for (let i = 0; i < params.length; i += 1) {
    const code = params[i];
    switch (true) {
      case code === 0: {
         
        for (const k of Object.keys(style) as (keyof AnsiStyle)[]) delete style[k];
        break;
      }
      case code === 1: style.bold = true; break;
      case code === 2: style.dim = true; break;
      case code === 3: style.italic = true; break;
      case code === 4: style.underline = true; break;
      case code === 9: style.strike = true; break;
      case code === 22: style.bold = undefined; style.dim = undefined; break;
      case code === 23: style.italic = undefined; break;
      case code === 24: style.underline = undefined; break;
      case code === 29: style.strike = undefined; break;
      case code >= 30 && code <= 37: style.color = PALETTE_16[code - 30]; break;
      case code >= 90 && code <= 97: style.color = PALETTE_16[code - 90 + 8]; break;
      case code >= 40 && code <= 47: style.background = PALETTE_16[code - 40]; break;
      case code >= 100 && code <= 107: style.background = PALETTE_16[code - 100 + 8]; break;
      case code === 39: style.color = undefined; break;
      case code === 49: style.background = undefined; break;
      case code === 38 || code === 48: {
        const target: "color" | "background" = code === 38 ? "color" : "background";
        const mode = params[i + 1];
        if (mode === 5 && params.length > i + 2) {
          style[target] = color256(params[i + 2]);
          i += 2;
        } else if (mode === 2 && params.length > i + 4) {
          style[target] = `rgb(${params[i + 2]},${params[i + 3]},${params[i + 4]})`;
          i += 4;
        }
        break;
      }
      default:
         
        break;
    }
  }
  return style;
}

const CSI = /\x1b\[([0-9;]*)([A-Za-z])/g;

export function parseAnsi(text: string): AnsiSegment[] {
  if (!hasAnsi(text)) return [{ text, style: {} }];

  const segments: AnsiSegment[] = [];
  let style: AnsiStyle = {};
  let lastIndex = 0;
  CSI.lastIndex = 0;

  const pushText = (chunk: string) => {
    if (chunk.length === 0) return;
     
    segments.push({ text: chunk, style: { ...style } });
  };

  let match: RegExpExecArray | null;
  while ((match = CSI.exec(text)) !== null) {
    pushText(text.slice(lastIndex, match.index));
    lastIndex = match.index + match[0].length;
    if (match[2] === "m") {
      const params = match[1] === "" ? [0] : match[1].split(";").map((p) => Number(p) || 0);
      style = applySgr(style, params);
    }
     
  }
  pushText(text.slice(lastIndex));

  return segments.length > 0 ? segments : [{ text: "", style: {} }];
}

export function ansiStyleToCss(style: AnsiStyle): Record<string, string | number> {
  const css: Record<string, string | number> = {};
  if (style.color) css.color = style.color;
  if (style.background) css.backgroundColor = style.background;
  if (style.bold) css.fontWeight = 700;
  if (style.dim) css.opacity = 0.7;
  if (style.italic) css.fontStyle = "italic";
  const decorations: string[] = [];
  if (style.underline) decorations.push("underline");
  if (style.strike) decorations.push("line-through");
  if (decorations.length > 0) css.textDecoration = decorations.join(" ");
  return css;
}
