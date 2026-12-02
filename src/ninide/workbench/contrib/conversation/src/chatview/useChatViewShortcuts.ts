/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useRef } from "react";

export type UseChatViewShortcutsParams = {
   
  onToggleFind?: () => void;
   
  onCloseFind?: () => void;
   
  findOpen?: boolean;
   
  hasMessages?: boolean;
   
  onToggleCanvas?: () => void;
   
  onToggleToolPanel?: () => void;
};

export type UseChatViewShortcutsResult = {
   
  handleKeyDown: (event: React.KeyboardEvent<HTMLDivElement>) => void;
};

function isMetaOrCtrl(event: { metaKey: boolean; ctrlKey: boolean }): boolean {
  return event.metaKey || event.ctrlKey;
}

function isEditingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.tagName !== "string") return false;
  const tag = el.tagName.toLowerCase();
  if (tag === "textarea" || tag === "input") return true;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (el as any).isContentEditable === true;
}

export function useChatViewShortcuts({
  onToggleFind,
  onCloseFind,
  onToggleCanvas,
  onToggleToolPanel,
  findOpen,
  hasMessages = true,
}: UseChatViewShortcutsParams): UseChatViewShortcutsResult {
  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.key === "Escape" && findOpen && !isEditingTarget(event.target)) {
        event.preventDefault();
        onCloseFind?.();
        return;
      }
      if (isMetaOrCtrl(event) && event.shiftKey && event.key.toLowerCase() === "c") {
        if (!onToggleCanvas) return;
        event.preventDefault();
        onToggleCanvas();
        return;
      }
       
      if (isMetaOrCtrl(event) && event.shiftKey && event.key.toLowerCase() === "t") {
        if (!onToggleToolPanel) return;
        event.preventDefault();
        onToggleToolPanel();
        return;
      }
      if (isMetaOrCtrl(event) && event.key.toLowerCase() === "f") {
        if (!hasMessages) return;
        event.preventDefault();
        onToggleFind?.();
      }
    },
    [findOpen, hasMessages, onToggleFind, onCloseFind, onToggleCanvas, onToggleToolPanel],
  );

  return { handleKeyDown };
}

export function useChatViewGlobalShortcuts({
  enabled,
  onOpenFind,
}: {
   
  enabled: boolean;
  onOpenFind: () => void;
}): void {

  const onOpenFindRef = useRef(onOpenFind);
  onOpenFindRef.current = onOpenFind;

  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        onOpenFindRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);
}
