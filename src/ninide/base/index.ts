/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export { DisposableStore, toDisposable, type IDisposable } from "./common/lifecycle.js";
export { Color, HSLA, HSVA, RGBA } from "./common/color.js";
export { parse as parseJsonC, type ParseError, type ParseOptions } from "./common/json.js";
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
