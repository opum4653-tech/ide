/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  cloneElement,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

export interface TooltipProps {
  content: string | null | undefined;
  side?: "top" | "bottom";
  delayMs?: number;
  disabled?: boolean;
  children: ReactElement;
}

interface TooltipCoords {
  left: number;
  top: number;
  placement: "top" | "bottom";
}

function callHandler<E>(original: unknown, event: E): void {
  if (typeof original === "function") {
    (original as (ev: E) => void)(event);
  }
}

/** Official theme-aware floating tooltip primitive backed by a fixed body portal. */
export function Tooltip({
  content,
  side = "top",
  delayMs = 280,
  disabled = false,
  children,
}: TooltipProps) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<TooltipCoords | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const tipRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const tooltipId = useId();
  const text = typeof content === "string" ? content.trim() : "";

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const showSoon = useCallback(() => {
    if (disabled || !text) return;
    clearTimer();
    if (delayMs <= 0) {
      setOpen(true);
      return;
    }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setOpen(true);
    }, delayMs);
  }, [clearTimer, delayMs, disabled, text]);

  const hideNow = useCallback(() => {
    clearTimer();
    setOpen(false);
  }, [clearTimer]);

  useEffect(() => () => clearTimer(), [clearTimer]);

  useEffect(() => {
    if (!text || disabled) {
      setOpen(false);
    }
  }, [disabled, text]);

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) {
      setCoords(null);
      return;
    }
    const updatePosition = () => {
      const anchor = triggerRef.current;
      if (!anchor) return;
      const r = anchor.getBoundingClientRect();
      const tipEl = tipRef.current;
      const tipW = tipEl?.offsetWidth ?? 140;
      const tipH = tipEl?.offsetHeight ?? 24;
      let placement: "top" | "bottom" = side;
      if (side === "top" && r.top - tipH - 8 < 4 && r.bottom + tipH + 8 <= window.innerHeight - 4) {
        placement = "bottom";
      } else if (side === "bottom" && r.bottom + tipH + 8 > window.innerHeight - 4 && r.top - tipH - 8 >= 4) {
        placement = "top";
      }
      const centerX = r.left + r.width / 2;
      const clampedX = Math.max(tipW / 2 + 8, Math.min(window.innerWidth - tipW / 2 - 8, centerX));
      const top = placement === "top" ? Math.max(4, r.top - 6) : Math.min(window.innerHeight - tipH - 4, r.bottom + 6);
      setCoords({ left: clampedX, top, placement });
    };
    updatePosition();
    window.addEventListener("scroll", hideNow, true);
    window.addEventListener("resize", hideNow);
    return () => {
      window.removeEventListener("scroll", hideNow, true);
      window.removeEventListener("resize", hideNow);
    };
  }, [hideNow, open, side, text]);

  if (!isValidElement(children) || !text) {
    return children as ReactNode;
  }

  const childProps = children.props as Record<string, unknown>;
  const mergedTrigger = cloneElement(children, {
    ref: (node: HTMLElement | null) => {
      triggerRef.current = node;
      const origRef = (children as unknown as { ref?: unknown }).ref;
      if (typeof origRef === "function") (origRef as (n: HTMLElement | null) => void)(node);
      else if (origRef && typeof origRef === "object") (origRef as { current: HTMLElement | null }).current = node;
    },
    "aria-describedby": open ? tooltipId : childProps["aria-describedby"],
    onMouseEnter: (e: MouseEvent<HTMLElement>) => {
      callHandler(childProps.onMouseEnter, e);
      showSoon();
    },
    onMouseLeave: (e: MouseEvent<HTMLElement>) => {
      callHandler(childProps.onMouseLeave, e);
      hideNow();
    },
    onMouseDown: (e: MouseEvent<HTMLElement>) => {
      callHandler(childProps.onMouseDown, e);
      hideNow();
    },
    onFocus: (e: FocusEvent<HTMLElement>) => {
      callHandler(childProps.onFocus, e);
      showSoon();
    },
    onBlur: (e: FocusEvent<HTMLElement>) => {
      callHandler(childProps.onBlur, e);
      hideNow();
    },
  } as Record<string, unknown>);

  return (
    <>
      {mergedTrigger}
      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={tipRef}
            id={tooltipId}
            role="tooltip"
            data-side={coords?.placement ?? side}
            className="wb-tooltip wb-tooltip-pop"
            style={{
              left: coords?.left ?? -9999,
              top: coords?.top ?? -9999,
              visibility: coords ? "visible" : "hidden",
            }}
          >
            {text}
          </div>,
          document.body,
        )}
    </>
  );
}
