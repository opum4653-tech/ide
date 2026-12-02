/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

const ZERO_RECT: DOMRect = {
  x: 0,
  y: 0,
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
  width: 0,
  height: 0,
  toJSON: () => ({}),
} as DOMRect;

function zeroRectList(): DOMRectList {
  const list = [ZERO_RECT] as unknown as DOMRectList & DOMRect[];
  list.item = (index: number) => list[index] ?? null;
  return list;
}

export function installProseMirrorJsdomShims(): void {
  if (typeof Range !== "undefined" && !Range.prototype.getClientRects) {
    Range.prototype.getClientRects = zeroRectList;
    Range.prototype.getBoundingClientRect = () => ZERO_RECT;
  }
  if (typeof Element !== "undefined" && !Element.prototype.getClientRects) {
    Element.prototype.getClientRects = zeroRectList;
    Element.prototype.getBoundingClientRect = () => ZERO_RECT;
  }
  if (typeof document !== "undefined") {
    const caretRangeFromPoint = (document as Document & {
      caretRangeFromPoint?: () => Range | null;
    }).caretRangeFromPoint;
    if (!caretRangeFromPoint) {
      (document as Document & { caretRangeFromPoint?: () => Range | null }).caretRangeFromPoint =
        () => null;
    }
  }
}

installProseMirrorJsdomShims();
