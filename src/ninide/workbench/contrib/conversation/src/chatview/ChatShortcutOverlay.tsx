/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import {
  KeyboardShortcutsDialog,
  DEFAULT_SHORTCUTS,
  useShortcut,
  type ShortcutEntry,
} from "@ninide/ui-shell";

export const CHAT_SHORTCUTS: ShortcutEntry[] = [
  { id: "chat-find", keys: "⌘ F", label: "Find in the current conversation", category: "Chat" },
  { id: "chat-find-next", keys: "⌘ G", label: "Find next", category: "Chat" },
  { id: "chat-find-prev", keys: "⌘ ⇧ G", label: "Find previous", category: "Chat" },
  { id: "chat-retry", keys: "⌘ R", label: "Regenerate the last response", category: "Chat" },
  { id: "chat-edit-last", keys: "⌘ E", label: "Edit the last user message", category: "Chat" },
  { id: "chat-stop", keys: "Esc", label: "Stop generating", category: "Chat" },
  { id: "chat-pause", keys: "⌘ P", label: "Pause generation (soft stop; keep context)", category: "Chat" },
  { id: "chat-clear", keys: "⌘ L", label: "Clear the current input", category: "Editing" },
  { id: "chat-send", keys: "⌘ ⏎", label: "Send from any focus location", category: "Editing" },
  { id: "chat-history-prev", keys: "↑", label: "Previous input in history", category: "Editing" },
  { id: "chat-history-next", keys: "↓", label: "Next input in history", category: "Editing" },
  { id: "chat-tools-panel", keys: "⌘ ⇧ T", label: "Toggle the tools panel", category: "Tools" },
  { id: "chat-canvas", keys: "⌘ ⇧ C", label: "Toggle the canvas panel", category: "Tools" },
  { id: "chat-shortcuts", keys: "? / ⌘ /", label: "Show keyboard shortcuts", category: "Help" },
];

export function mergeShortcutEntries(
  ...groups: ReadonlyArray<ReadonlyArray<ShortcutEntry> | undefined>
): ShortcutEntry[] {
  const byId = new Map<string, ShortcutEntry>();
  for (const group of groups) {
    if (!group) continue;
    for (const entry of group) byId.set(entry.id, entry);
  }
  return [...byId.values()];
}

export const ALL_SHORTCUTS: ShortcutEntry[] = mergeShortcutEntries(
  DEFAULT_SHORTCUTS,
  CHAT_SHORTCUTS,
);

export type ChatShortcutOverlayProps = {
   
  extraShortcuts?: ShortcutEntry[];

  open?: boolean;
  onOpenChange?: (open: boolean) => void;
   
  triggerKey?: string;
   
  alsoCtrlSlash?: boolean;
   
  shortcuts?: ShortcutEntry[];
};

export function ChatShortcutOverlay({
  extraShortcuts,
  open: openProp,
  onOpenChange,
  triggerKey = "?",
  alsoCtrlSlash = true,
  shortcuts,
}: ChatShortcutOverlayProps) {
  const isControlled = openProp !== undefined;
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = isControlled ? openProp : uncontrolledOpen;
  const setOpen = (next: boolean) => {
    if (!isControlled) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };

  useShortcut(
    { key: triggerKey, when: () => !isControlled && !uncontrolledOpen },
    () => setUncontrolledOpen(true),
  );
  useShortcut(
    { key: "/", mod: true, when: () => !isControlled && alsoCtrlSlash && !uncontrolledOpen },
    () => setUncontrolledOpen(true),
  );

  useEffect(() => {
    if (!open || isControlled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setUncontrolledOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, isControlled]);

  const entries = shortcuts ?? mergeShortcutEntries(ALL_SHORTCUTS, extraShortcuts);

  return (
    <KeyboardShortcutsDialog open={open} onClose={() => setOpen(false)} shortcuts={entries} />
  );
}
