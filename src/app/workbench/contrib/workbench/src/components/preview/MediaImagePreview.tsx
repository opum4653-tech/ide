/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useRef, useState } from "react";

const ZOOM_LEVELS = [
  0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.5, 2, 3, 5, 7, 10, 15, 20,
] as const;

const MIN_ZOOM = ZOOM_LEVELS[0];
const MAX_ZOOM = ZOOM_LEVELS[ZOOM_LEVELS.length - 1];
const PIXELATION_THRESHOLD = 2;

type ScaleMode = "fit" | number;

function clampZoom(value: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, value));
}

function nextZoomIn(current: number): number {
  for (const level of ZOOM_LEVELS) {
    if (level > current + 0.001) return level;
  }
  return MAX_ZOOM;
}

function nextZoomOut(current: number): number {
  for (let i = ZOOM_LEVELS.length - 1; i >= 0; i--) {
    const level = ZOOM_LEVELS[i]!;
    if (level < current - 0.001) return level;
  }
  return MIN_ZOOM;
}

export interface MediaImagePreviewProps {
  src: string;
  filename: string;
  className?: string;
}

/**
 * Pure VS Code `extensions/media-preview` aligned image & SVG viewer:
 * - scale-to-fit initial mode with theme-adaptive transparency checkerboard
 * - click zooms directly from fit to 100% (or steps up if already >= 100%)
 * - Alt+Click / Shift+Click zooms out (returns to fit below fitted scale)
 * - double-click or Escape resets to scale-to-fit
 * - Ctrl+Wheel zoom, drag-to-pan when zoomed, pixelated rendering at >= 200%
 * - zero custom bottom toolbar inside the image viewport
 */
export function MediaImagePreview({ src, filename, className }: MediaImagePreviewProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
    moved: boolean;
  } | null>(null);

  const [scale, setScale] = useState<ScaleMode>("fit");
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(null);
  const [altPressed, setAltPressed] = useState(false);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    setScale("fit");
    setNaturalSize(null);
  }, [src]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Alt") setAltPressed(true);
      if (e.key === "Escape") setScale("fit");
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Alt") setAltPressed(false);
    };
    const onBlur = () => setAltPressed(false);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  const fittedScale = useCallback((): number => {
    const img = imgRef.current;
    if (img && naturalSize && naturalSize.width > 0) {
      const rendered = img.getBoundingClientRect().width;
      if (rendered > 0) return clampZoom(rendered / naturalSize.width);
    }
    return 1;
  }, [naturalSize]);

  const zoomIn = useCallback(() => {
    setScale((prev) => {
      if (prev === "fit") {
        const fit = fittedScale();
        return fit < 0.99 ? 1 : nextZoomIn(fit);
      }
      return nextZoomIn(prev);
    });
  }, [fittedScale]);

  const zoomOut = useCallback(() => {
    setScale((prev) => {
      if (prev === "fit") return "fit";
      const next = nextZoomOut(prev);
      return next <= fittedScale() + 0.001 && next < 1 ? "fit" : next;
    });
  }, [fittedScale]);

  const handleWheel = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      if (e.deltaY < 0) zoomIn();
      else if (e.deltaY > 0) zoomOut();
    },
    [zoomIn, zoomOut],
  );

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 || scale === "fit") return;
      const stage = stageRef.current;
      if (!stage) return;
      dragRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        scrollLeft: stage.scrollLeft,
        scrollTop: stage.scrollTop,
        moved: false,
      };
      setDragging(true);
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    [scale],
  );

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const stage = stageRef.current;
    if (!drag || !stage) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) drag.moved = true;
    stage.scrollLeft = drag.scrollLeft - dx;
    stage.scrollTop = drag.scrollTop - dy;
  }, []);

  const handlePointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDragging(false);
  }, []);

  const handleImageClick = useCallback(
    (e: React.MouseEvent<HTMLImageElement>) => {
      if (dragRef.current?.moved) {
        dragRef.current = null;
        return;
      }
      dragRef.current = null;
      if (e.altKey || e.shiftKey) {
        zoomOut();
      } else {
        zoomIn();
      }
    },
    [zoomIn, zoomOut],
  );

  const isFit = scale === "fit";
  const isPixelated = typeof scale === "number" && scale >= PIXELATION_THRESHOLD;

  const imgStyle =
    !isFit && naturalSize && naturalSize.width > 0
      ? {
          width: `${Math.max(1, Math.round(naturalSize.width * scale))}px`,
          height: "auto",
        }
      : undefined;

  return (
    <div
      className={"vscode-image-preview" + (className ? ` ${className}` : "")}
      data-scale-mode={isFit ? "fit" : "zoom"}
      data-scale-value={isFit ? "fit" : String(scale)}
    >
      <div
        ref={stageRef}
        className={
          "vscode-image-preview__stage" +
          (isFit ? " vscode-image-preview__stage--fit" : "") +
          (altPressed ? " vscode-image-preview__stage--zoom-out" : "") +
          (dragging ? " vscode-image-preview__stage--dragging" : "")
        }
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <img
          ref={imgRef}
          src={src}
          alt={filename}
          draggable={false}
          style={imgStyle}
          className={
            "vscode-image-preview__img" +
            (isFit ? " vscode-image-preview__img--fit" : "") +
            (isPixelated ? " vscode-image-preview__img--pixelated" : "")
          }
          onLoad={(e) => {
            const el = e.currentTarget;
            if (el.naturalWidth > 0 && el.naturalHeight > 0) {
              setNaturalSize({ width: el.naturalWidth, height: el.naturalHeight });
            }
          }}
          onClick={handleImageClick}
          onDoubleClick={() => setScale("fit")}
        />
      </div>
    </div>
  );
}
