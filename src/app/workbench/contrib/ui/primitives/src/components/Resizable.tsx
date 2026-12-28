/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import styles from "../styles/Resizable.module.css";

export interface ResizableProps {
  children: ReactNode;

  edge?: "left" | "right";
  min?: number;
  max?: number;
  /** Maximum share of the viewport width this panel may use. Defaults to 0.4. */
  maxViewportFraction?: number;
  defaultWidth?: number;
   
  storageKey?: string;
   
  disabled?: boolean;
   
  className?: string;
   
  handleClassName?: string;
   
  onWidthChange?(width: number): void;

  collapsible?: boolean;

  snapThreshold?: number;

  onCollapse?(): void;

  handleLabel?: string;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(Math.max(v, min), max);
}

function readStoredWidth(
  key: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (!key || typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const n = Number(raw);
    return Number.isFinite(n) ? clamp(n, min, max) : fallback;
  } catch {
    return fallback;
  }
}

export function Resizable({
  children,
  edge = "right",
  min = 180,
  max = 520,
  maxViewportFraction = 0.4,
  defaultWidth = 280,
  storageKey,
  disabled = false,
  className,
  handleClassName,
  onWidthChange,
  collapsible = false,
  snapThreshold,
  onCollapse,
  handleLabel = "Resize panel",
}: ResizableProps) {
  const [width, setWidth] = useState<number>(() =>
    readStoredWidth(storageKey, defaultWidth, min, max),
  );
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window === "undefined" ? max / 0.4 : window.innerWidth,
  );
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const handleResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const responsiveMax = Math.min(
    max,
    Math.max(1, Math.floor(viewportWidth * Math.min(1, Math.max(0.05, maxViewportFraction)))),
  );
  const responsiveMin = Math.min(
    min,
    responsiveMax,
    Math.max(1, Math.floor(viewportWidth * 0.25)),
  );
  const visibleWidth = clamp(width, responsiveMin, responsiveMax);

  useEffect(() => {
    setWidth(readStoredWidth(storageKey, defaultWidth, min, max));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  const dragRef = useRef<{ startX: number; startWidth: number } | null>(null);
  const widthRef = useRef(width);
  widthRef.current = visibleWidth;

  const persist = useCallback(
    (next: number) => {
      if (!storageKey || typeof window === "undefined") return;
      try {
        window.localStorage.setItem(storageKey, String(next));
      } catch {
         
      }
    },
    [storageKey],
  );

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (disabled) return;
      e.preventDefault();
      (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
      dragRef.current = { startX: e.clientX, startWidth: widthRef.current };
      setDragging(true);
    },
    [disabled],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const d = dragRef.current;
      if (!d) return;
      const delta = e.clientX - d.startX;
      const raw = edge === "right" ? d.startWidth + delta : d.startWidth - delta;
      if (collapsible && onCollapse) {
        const threshold =
          snapThreshold !== undefined
            ? Math.min(snapThreshold, responsiveMin)
            : Math.floor(responsiveMin * 0.6);
        if (raw <= threshold) {
          dragRef.current = null;
          setDragging(false);
          (e.target as HTMLElement).releasePointerCapture?.(e.pointerId);
          const restoreWidth = clamp(d.startWidth, responsiveMin, responsiveMax);
          widthRef.current = restoreWidth;
          setWidth(restoreWidth);
          persist(restoreWidth);
          onWidthChange?.(restoreWidth);
          onCollapse();
          return;
        }
      }
      const next = clamp(raw, responsiveMin, responsiveMax);
      widthRef.current = next;
      setWidth(next);
    },
    [collapsible, edge, onCollapse, onWidthChange, persist, responsiveMax, responsiveMin, snapThreshold],
  );

  const endDrag = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!dragRef.current) return;
      dragRef.current = null;
      setDragging(false);
      (e.target as HTMLElement).releasePointerCapture?.(e.pointerId);
      persist(widthRef.current);
      onWidthChange?.(widthRef.current);
    },
    [persist, onWidthChange],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (disabled) return;
      const step = e.shiftKey ? 32 : 8;
      let next: number | null = null;
      const forward = edge === "right" ? 1 : -1;
      if (e.key === "ArrowRight") next = widthRef.current + step * forward;
      else if (e.key === "ArrowLeft") next = widthRef.current - step * forward;
      else if (e.key === "Home") next = responsiveMin;
      else if (e.key === "End") next = responsiveMax;
      if (next === null) return;
      e.preventDefault();
      const clamped = clamp(next, responsiveMin, responsiveMax);
      widthRef.current = clamped;
      setWidth(clamped);
      persist(clamped);
      onWidthChange?.(clamped);
    },
    [disabled, edge, responsiveMin, responsiveMax, persist, onWidthChange],
  );

  const wrapperStyle = useMemo(
    () => ({ width: disabled ? undefined : `${visibleWidth}px` }),
    [disabled, visibleWidth],
  );

  const handle = disabled ? null : (
    <div

      role="separator"
      aria-orientation="vertical"
      aria-label={handleLabel}
      aria-valuenow={visibleWidth}
      aria-valuemin={responsiveMin}
      aria-valuemax={responsiveMax}
      tabIndex={0}
      className={
        styles.handle +
        (edge === "left" ? " " + styles.handleLeft : "") +
        (dragging ? " " + styles.handleActive : "") +
        (handleClassName ? " " + handleClassName : "")
      }
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onKeyDown={handleKeyDown}
      data-dragging={dragging ? "true" : "false"}
    />
  );

  return (
    <div
      className={styles.wrapper + (className ? " " + className : "")}
      style={wrapperStyle}
      data-resizable-edge={edge}
    >
      {edge === "left" ? handle : null}
      <div className={styles.content}>{children}</div>
      {edge === "right" ? handle : null}
    </div>
  );
}

export function clampWidth(v: number, min: number, max: number): number {
  return clamp(v, min, max);
}
