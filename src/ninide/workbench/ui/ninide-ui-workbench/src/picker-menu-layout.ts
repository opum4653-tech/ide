import {
  AnchorAlignment,
  AnchorPosition,
  getContextViewMaxHeight,
  layout2d,
} from "@ninide/base/layout";

import type { ILayout2DResult } from "@ninide/base/layout";

const VIEWPORT_PADDING = 8;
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
  const viewportTop = Math.max(0, container.getBoundingClientRect().top);
  const triggerRect = trigger.getBoundingClientRect();
  const spaceAbove = Math.max(
    0,
    triggerRect.top - viewportTop - VIEWPORT_PADDING,
  );
  const spaceBelow = Math.max(
    0,
    window.innerHeight - VIEWPORT_PADDING - triggerRect.bottom,
  );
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
  const layout = layout2d(
    {
      top: viewportTop,
      left: 0,
      width: window.innerWidth,
      height: window.innerHeight - viewportTop - VIEWPORT_PADDING,
    },
    { width: menuRect.width, height: menuRect.height },
    triggerRect,
    {
      anchorAlignment: AnchorAlignment.RIGHT,
      anchorPosition: AnchorPosition.BELOW,
    },
  );

  return { ...layout, width: menuRect.width, maxHeight };
}
