/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";

import {
  AnchorAlignment,
  AnchorAxisAlignment,
  AnchorPosition,
  LayoutAnchorPosition,
  getContextViewMaxHeight,
  layout,
  layout2d,
} from "./layout.js";

describe("VS Code layout rules", () => {
  it("places a view before or flips it after its anchor", () => {
    expect(
      layout(200, 20, {
        offset: 50,
        size: 50,
        position: LayoutAnchorPosition.Before,
      }),
    ).toEqual({ position: 100, result: "ok" });

    expect(
      layout(200, 20, {
        offset: 150,
        size: 50,
        position: LayoutAnchorPosition.Before,
      }),
    ).toEqual({ position: 130, result: "flipped" });
  });

  it("flips an anchored view below when it does not fit above", () => {
    const result = layout2d(
      { top: 0, left: 0, width: 800, height: 600 },
      { width: 200, height: 100 },
      { top: 8, left: 500, width: 100, height: 24 },
      {
        anchorAlignment: AnchorAlignment.RIGHT,
        anchorPosition: AnchorPosition.ABOVE,
      },
    );

    expect(result).toMatchObject({
      top: 32,
      left: 400,
      anchorAlignment: AnchorAlignment.RIGHT,
      anchorPosition: AnchorPosition.BELOW,
    });
  });

  it("keeps context-view placement relative to a nonzero container top", () => {
    const result = layout2d(
      { top: 40, left: 0, width: 500, height: 560 },
      { width: 160, height: 80 },
      { top: 48, left: 300, width: 100, height: 24 },
      {
        anchorAlignment: AnchorAlignment.RIGHT,
        anchorPosition: AnchorPosition.ABOVE,
      },
    );

    expect(result).toMatchObject({
      top: 72,
      anchorPosition: AnchorPosition.BELOW,
    });
  });

  it("flips a horizontal submenu to the left when the right side is too narrow", () => {
    const result = layout2d(
      { top: 0, left: 0, width: 500, height: 600 },
      { width: 160, height: 200 },
      { top: 120, left: 460, width: 30, height: 28 },
      {
        anchorAxisAlignment: AnchorAxisAlignment.HORIZONTAL,
        anchorAlignment: AnchorAlignment.LEFT,
        anchorPosition: AnchorPosition.BELOW,
      },
    );

    expect(result).toMatchObject({
      top: 120,
      left: 300,
      anchorAlignment: AnchorAlignment.RIGHT,
    });
  });

  it("limits a context view to its container's visible window height", () => {
    expect(getContextViewMaxHeight(600, 40)).toBe(525);
    expect(getContextViewMaxHeight(600, 40, 1.25)).toBe(420);
    expect(getContextViewMaxHeight(20, 40)).toBe(10);
  });
});
