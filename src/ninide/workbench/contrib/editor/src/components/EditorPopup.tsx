/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { localize } from "@ninide/nls";
import { computePopupPosition, type RectLike } from "../lib/suggestionPopup";
import styles from "../styles/EditorPopup.module.css";

export interface EditorPopupProps {
  visible: boolean;
   
  rect: RectLike | null;
  children: ReactNode;
  className?: string;
   
  role?: string;
  ariaLabel?: string;
}

export function EditorPopup({
  visible,
  rect,
  children,
  className,
  role = "toolbar",
  ariaLabel = localize("editor.popup.defaultAriaLabel", "Format Toolbar"),
}: EditorPopupProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState({ left: 0, top: 0, placement: "bottom-start" });

  useLayoutEffect(() => {
    if (!visible) return;
    const measured = ref.current?.getBoundingClientRect();
    const viewport = {
      width: typeof window === "undefined" ? 1024 : window.innerWidth || 1024,
      height: typeof window === "undefined" ? 768 : window.innerHeight || 768,
    };
    setOffset(
      computePopupPosition(rect, {
        width: measured?.width || 280,
        height: measured?.height || 40,
      }, viewport),
    );
  }, [visible, rect]);

  if (!visible || typeof document === "undefined") return null;

  return createPortal(
    <div
      ref={ref}
      role={role}
      aria-label={ariaLabel}
      data-placement={offset.placement}
      className={[styles.popup, className].filter(Boolean).join(" ")}
      style={{ left: offset.left, top: offset.top }}
      onMouseDown={(event) => event.preventDefault()}
    >
      {children}
    </div>,
    document.body,
  );
}
