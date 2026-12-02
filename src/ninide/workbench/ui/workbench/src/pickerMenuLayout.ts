/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  AnchorAlignment,
  AnchorPosition,
  getContextViewMaxHeight,
  layout2d,
} from "@ninide/base/layout";

import type { ILayout2DResult } from "@ninide/base/layout";

const VIEWPORT_PADDING = 8;
const STATUSBAR_CLEARANCE = 32;
const GAP = 6;
const MIN_MENU_HEIGHT = 10;

export type PickerMenuPosition = ILayout2DResult & {
  width: number;
  maxHeight: number;
};

export function positionPickerMenu(
  trigger: HTMLElement,
  menu: HTMLElement,
  requestedMaxHeight: number,
): PickerMenuPosition {
  const container =
    trigger.closest<HTMLElement>(".app__body") ?? document.body;
  const containerRect = container.getBoundingClientRect();
  const viewportTop = Math.max(0, containerRect.top) + VIEWPORT_PADDING;
  const viewportBottom =
    Math.min(
      window.innerHeight - STATUSBAR_CLEARANCE,
      containerRect.bottom > 0
        ? containerRect.bottom
        : window.innerHeight - STATUSBAR_CLEARANCE,
    ) - VIEWPORT_PADDING;

  const triggerRect = trigger.getBoundingClientRect();
  const spaceAbove = Math.max(0, triggerRect.top - GAP - viewportTop);
  const spaceBelow = Math.max(0, viewportBottom - (triggerRect.bottom + GAP));
  const maxHeight = Math.max(
    MIN_MENU_HEIGHT,
    Math.min(
      requestedMaxHeight,
      getContextViewMaxHeight(window.innerHeight, viewportTop),
      Math.max(spaceAbove, spaceBelow),
    ),
  );

  menu.style.maxHeight = `${maxHeight}px`;
  const menuRect = menu.getBoundingClientRect();
  const paddedTrigger = {
    top: triggerRect.top - GAP,
    left: triggerRect.left,
    width: triggerRect.width,
    height: triggerRect.height + GAP * 2,
  };
  const layout = layout2d(
    {
      top: viewportTop,
      left: 0,
      width: window.innerWidth - VIEWPORT_PADDING,
      height: Math.max(MIN_MENU_HEIGHT, viewportBottom - viewportTop),
    },
    { width: menuRect.width, height: menuRect.height },
    paddedTrigger,
    {
      anchorAlignment: AnchorAlignment.RIGHT,
      anchorPosition: AnchorPosition.BELOW,
    },
  );

  return { ...layout, width: menuRect.width, maxHeight };
}
