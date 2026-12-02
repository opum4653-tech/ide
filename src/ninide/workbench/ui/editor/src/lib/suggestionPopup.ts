/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ReactNode } from "react";

export interface RectLike {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width?: number;
  height?: number;
}

export interface PopupPosition {
   
  left: number;
  top: number;
   
  placement: "bottom-start" | "top-start";
}

const POPUP_MARGIN = 8;
const FLIP_THRESHOLD = 240;

export function computePopupPosition(
  rect: RectLike | null,
  size: { width: number; height: number } = { width: 320, height: FLIP_THRESHOLD },
  viewport: { width: number; height: number } = { width: 1024, height: 768 },
): PopupPosition {
  if (!rect) {
    return { left: POPUP_MARGIN, top: POPUP_MARGIN, placement: "bottom-start" };
  }
  const spaceBelow = viewport.height - rect.bottom;
  const placement: PopupPosition["placement"] =
    spaceBelow < size.height && rect.top > spaceBelow ? "top-start" : "bottom-start";
  const top = placement === "bottom-start" ? rect.bottom + 6 : Math.max(POPUP_MARGIN, rect.top - size.height - 6);
  const maxLeft = Math.max(POPUP_MARGIN, viewport.width - size.width - POPUP_MARGIN);
  return {
    left: Math.min(Math.max(rect.left, POPUP_MARGIN), maxLeft),
    top,
    placement,
  };
}

export interface SuggestionPopup {
   
  element: HTMLElement;
   
  render(node: ReactNode): void;
   
  position(rect: RectLike | null): void;
   
  destroy(): void;
}

export function createSuggestionPopup(deps: {
  createRenderer: (container: HTMLElement) => { render(node: ReactNode): void; unmount(): void };
  appendTo?: HTMLElement | null;
  className?: string;
}): SuggestionPopup {
  const container = document.createElement("div");
  container.className = deps.className ?? "ob-editor-suggestion-popup";
  container.setAttribute("data-ob-editor-popup", "true");
  container.style.position = "fixed";
  container.style.zIndex = "60";
  const host = deps.appendTo ?? document.body;
  host.appendChild(container);

  const renderer = deps.createRenderer(container);
  let destroyed = false;

  return {
    element: container,
    render(node) {
      if (destroyed) return;
      renderer.render(node);
    },
    position(rect) {
      if (destroyed) return;
      const measured = container.getBoundingClientRect();
      const pos = computePopupPosition(rect, {
        width: measured.width || 320,
        height: measured.height || FLIP_THRESHOLD,
      });
      container.dataset.placement = pos.placement;
      container.style.left = `${pos.left}px`;
      container.style.top = `${pos.top}px`;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      renderer.unmount();
      container.remove();
    },
  };
}
