/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getRegexByEncoder } from "@microsoft/tiktokenizer";

export { DisposableStore, toDisposable, type IDisposable } from "./common/lifecycle.js";
export { Color, HSLA, HSVA, RGBA } from "./common/color.js";
export { parse as parseJsonC, type ParseError, type ParseOptions } from "jsonc-parser";

const TIKTOKEN_O200K_RE = new RegExp(getRegexByEncoder("o200k_base"), "gu");
const NON_ASCII_RE = /[^\x00-\x7F]/;

/**
 * Estimates BPE token count using Microsoft's `@microsoft/tiktokenizer` (`o200k_base`)
 * pre-tokenizer rules without bundling multi-megabyte rank tables or network fetches.
 */
export function countTokens(text: string): number {
  if (!text) return 0;
  TIKTOKEN_O200K_RE.lastIndex = 0;
  let count = 0;
  let match: RegExpExecArray | null;
  while ((match = TIKTOKEN_O200K_RE.exec(text)) !== null) {
    const seg = match[0] ?? "";
    if (!seg) {
      TIKTOKEN_O200K_RE.lastIndex += 1;
      continue;
    }
    if (NON_ASCII_RE.test(seg)) {
      count += Math.max(1, seg.trim().length);
    } else if (seg.length > 8) {
      count += Math.ceil(seg.length / 4);
    } else {
      count += 1;
    }
  }
  return Math.max(1, count);
}
export {
  AnchorAlignment,
  AnchorAxisAlignment,
  AnchorPosition,
  LayoutAnchorMode,
  LayoutAnchorPosition,
  getContextViewMaxHeight,
  layout,
  layout2d,
  type IAnchor,
  type ILayout2DResult,
  type ILayoutAnchor,
  type ILayoutResult,
  type IRect,
} from "./common/layout.js";
