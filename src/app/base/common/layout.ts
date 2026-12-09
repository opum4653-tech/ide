/*---------------------------------------------------------------------------------------------
 * Copyright (c) Microsoft Corporation. All rights reserved.
 * Adapted from VS Code's src/vs/base/common/layout.ts at
 * 3c3f56db86a4034c108ae3642c8a58173d31b1ae.
 * Licensed under the MIT License. See ../LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

export interface IAnchor {
  x: number;
  y: number;
  width?: number;
  height?: number;
}

export enum AnchorAlignment {
  LEFT,
  RIGHT,
}

export enum AnchorPosition {
  BELOW,
  ABOVE,
}

export enum AnchorAxisAlignment {
  VERTICAL,
  HORIZONTAL,
}

export enum LayoutAnchorPosition {
  Before,
  After,
}

export enum LayoutAnchorMode {
  AVOID,
  ALIGN,
}

export interface ILayoutAnchor {
  offset: number;
  size: number;
  mode?: LayoutAnchorMode;
  position: LayoutAnchorPosition;
}

export interface ILayoutResult {
  position: number;
  result: "ok" | "flipped" | "overlap";
}

export interface IRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface ILayout2DResult {
  top: number;
  left: number;
  bottom: number;
  right: number;
  anchorAlignment: AnchorAlignment;
  anchorPosition: AnchorPosition;
}

export function getContextViewMaxHeight(
  windowHeight: number,
  containerTop: number,
  zoomLevel = 1,
): number {
  return Math.max(10, (windowHeight - containerTop - 35) / zoomLevel);
}

interface ILayout2DOptions {
  anchorAlignment?: AnchorAlignment;
  anchorPosition?: AnchorPosition;
  anchorAxisAlignment?: AnchorAxisAlignment;
}

export function layout(
  viewportSize: number,
  viewSize: number,
  anchor: ILayoutAnchor,
): ILayoutResult {
  const layoutAfterAnchorBoundary =
    anchor.mode === LayoutAnchorMode.ALIGN
      ? anchor.offset
      : anchor.offset + anchor.size;
  const layoutBeforeAnchorBoundary =
    anchor.mode === LayoutAnchorMode.ALIGN
      ? anchor.offset + anchor.size
      : anchor.offset;

  if (anchor.position === LayoutAnchorPosition.Before) {
    if (viewSize <= viewportSize - layoutAfterAnchorBoundary) {
      return { position: layoutAfterAnchorBoundary, result: "ok" };
    }

    if (viewSize <= layoutBeforeAnchorBoundary) {
      return {
        position: layoutBeforeAnchorBoundary - viewSize,
        result: "flipped",
      };
    }

    return { position: Math.max(viewportSize - viewSize, 0), result: "overlap" };
  }

  if (viewSize <= layoutBeforeAnchorBoundary) {
    return {
      position: layoutBeforeAnchorBoundary - viewSize,
      result: "ok",
    };
  }

  if (
    viewSize <= viewportSize - layoutAfterAnchorBoundary &&
    layoutBeforeAnchorBoundary < viewSize / 2
  ) {
    return { position: layoutAfterAnchorBoundary, result: "flipped" };
  }

  return { position: 0, result: "overlap" };
}

function rangesIntersect(
  start: number,
  end: number,
  otherStart: number,
  otherEnd: number,
): boolean {
  return start < otherEnd && otherStart < end;
}

export function layout2d(
  viewport: IRect,
  view: Pick<IRect, "width" | "height">,
  anchor: IRect,
  options: ILayout2DOptions = {},
): ILayout2DResult {
  let anchorAlignment = options.anchorAlignment ?? AnchorAlignment.LEFT;
  let anchorPosition = options.anchorPosition ?? AnchorPosition.BELOW;
  const anchorAxisAlignment =
    options.anchorAxisAlignment ?? AnchorAxisAlignment.VERTICAL;

  let top: number;
  let left: number;

  if (anchorAxisAlignment === AnchorAxisAlignment.VERTICAL) {
    const verticalAnchor: ILayoutAnchor = {
      offset: anchor.top - viewport.top,
      size: anchor.height,
      position:
        anchorPosition === AnchorPosition.BELOW
          ? LayoutAnchorPosition.Before
          : LayoutAnchorPosition.After,
    };
    const horizontalAnchor: ILayoutAnchor = {
      offset: anchor.left,
      size: anchor.width,
      position:
        anchorAlignment === AnchorAlignment.LEFT
          ? LayoutAnchorPosition.Before
          : LayoutAnchorPosition.After,
      mode: LayoutAnchorMode.ALIGN,
    };

    const verticalLayout = layout(viewport.height, view.height, verticalAnchor);
    top = verticalLayout.position + viewport.top;

    if (verticalLayout.result === "flipped") {
      anchorPosition =
        anchorPosition === AnchorPosition.BELOW
          ? AnchorPosition.ABOVE
          : AnchorPosition.BELOW;
    }

    if (
      rangesIntersect(
        top,
        top + view.height,
        verticalAnchor.offset,
        verticalAnchor.offset + verticalAnchor.size,
      )
    ) {
      horizontalAnchor.mode = LayoutAnchorMode.AVOID;
    }

    const horizontalLayout = layout(
      viewport.width,
      view.width,
      horizontalAnchor,
    );
    left = horizontalLayout.position;

    if (horizontalLayout.result === "flipped") {
      anchorAlignment =
        anchorAlignment === AnchorAlignment.LEFT
          ? AnchorAlignment.RIGHT
          : AnchorAlignment.LEFT;
    }
  } else {
    const horizontalAnchor: ILayoutAnchor = {
      offset: anchor.left,
      size: anchor.width,
      position:
        anchorAlignment === AnchorAlignment.LEFT
          ? LayoutAnchorPosition.Before
          : LayoutAnchorPosition.After,
    };
    const verticalAnchor: ILayoutAnchor = {
      offset: anchor.top,
      size: anchor.height,
      position:
        anchorPosition === AnchorPosition.BELOW
          ? LayoutAnchorPosition.Before
          : LayoutAnchorPosition.After,
      mode: LayoutAnchorMode.ALIGN,
    };

    const horizontalLayout = layout(
      viewport.width,
      view.width,
      horizontalAnchor,
    );
    left = horizontalLayout.position;

    if (horizontalLayout.result === "flipped") {
      anchorAlignment =
        anchorAlignment === AnchorAlignment.LEFT
          ? AnchorAlignment.RIGHT
          : AnchorAlignment.LEFT;
    }

    if (
      rangesIntersect(
        left,
        left + view.width,
        horizontalAnchor.offset,
        horizontalAnchor.offset + horizontalAnchor.size,
      )
    ) {
      verticalAnchor.mode = LayoutAnchorMode.AVOID;
    }

    const verticalLayout = layout(
      viewport.height,
      view.height,
      verticalAnchor,
    );
    top = verticalLayout.position + viewport.top;

    if (verticalLayout.result === "flipped") {
      anchorPosition =
        anchorPosition === AnchorPosition.BELOW
          ? AnchorPosition.ABOVE
          : AnchorPosition.BELOW;
    }
  }

  return {
    top,
    left,
    bottom: viewport.height - (top + view.height),
    right: viewport.width - (left + view.width),
    anchorAlignment,
    anchorPosition,
  };
}
