/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect } from "react";
import type { RefObject } from "react";

export interface RowPanelNavOptions {
  containerRef: RefObject<HTMLElement | null>;
   
  rowSelector: string;
  enabled?: boolean;
}

export function useRowPanelNav({ containerRef, rowSelector, enabled = true }: RowPanelNavOptions): void {
  useEffect(() => {
    const container = containerRef.current;
    if (!container || !enabled) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Home" && event.key !== "End") return;
      const rows = Array.from(container.querySelectorAll<HTMLElement>(rowSelector)).filter(
        (el) => !el.hidden && el.style.display !== "none" && el.closest("[hidden]") === null,
      );
      if (rows.length === 0) return;
      const active = document.activeElement as HTMLElement | null;
      const currentIndex = active ? rows.indexOf(active) : -1;
       
      if (currentIndex < 0) return;
      event.preventDefault();
      let next: number;
      if (event.key === "Home") next = 0;
      else if (event.key === "End") next = rows.length - 1;
      else if (event.key === "ArrowDown") next = Math.min(rows.length - 1, currentIndex + 1);
      else next = Math.max(0, currentIndex - 1);
      if (next !== currentIndex) rows[next]?.focus();
    };
    container.addEventListener("keydown", handler);
    return () => container.removeEventListener("keydown", handler);
  }, [containerRef, rowSelector, enabled]);
}
