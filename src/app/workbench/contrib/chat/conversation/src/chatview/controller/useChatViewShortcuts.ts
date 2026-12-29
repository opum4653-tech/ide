/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useRef } from "react";
import { useCommandHandler } from "@app/keybinding";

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
      }
    },
    [findOpen, onCloseFind],
  );

  useCommandHandler(
    "workbench.action.chat.toggleCanvas",
    onToggleCanvas
      ? () => {
          onToggleCanvas();
          return true;
        }
      : undefined,
  );

  useCommandHandler(
    "workbench.action.chat.toggleToolPanel",
    onToggleToolPanel
      ? () => {
          onToggleToolPanel();
          return true;
        }
      : undefined,
  );

  useCommandHandler(
    "actions.find",
    onToggleFind
      ? () => {
          if (!hasMessages) return false;
          onToggleFind();
          return true;
        }
      : undefined,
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

  useCommandHandler(
    "actions.find",
    enabled
      ? () => {
          onOpenFindRef.current();
          return true;
        }
      : undefined,
  );
}
