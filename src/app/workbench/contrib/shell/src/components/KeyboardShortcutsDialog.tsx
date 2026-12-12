/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState, useMemo } from "react";
import { Modal } from "@app/ui-primitives";
import { useShortcut } from "../controller/useShortcut";

export interface ShortcutEntry {
  id: string;
  keys: string;         
  label: string;
  category: string;
}

export const DEFAULT_SHORTCUTS: ShortcutEntry[] = [
  { id: "command-palette", keys: "⌘ K", label: "Open command palette", category: "Global" },
  { id: "new-session", keys: "⌘ N", label: "New session", category: "Global" },
  { id: "toggle-sidebar", keys: "⌘ B", label: "Toggle sidebar", category: "Global" },
  { id: "toggle-scene", keys: "⌘ /", label: "Toggle assistant view", category: "Global" },
  { id: "session-1", keys: "⌘ 1", label: "Switch to session 1", category: "Sessions" },
  { id: "session-9", keys: "⌘ 9", label: "Switch to session 9", category: "Sessions" },
  { id: "prev-session", keys: "⌘ ⇧ [", label: "Previous session", category: "Sessions" },
  { id: "next-session", keys: "⌘ ⇧ ]", label: "Next session", category: "Sessions" },
];

export interface KeyboardShortcutsDialogProps {
  open: boolean;
  onClose: () => void;
  shortcuts?: ShortcutEntry[];
}

export function KeyboardShortcutsDialog({
  open,
  onClose,
  shortcuts = DEFAULT_SHORTCUTS,
}: KeyboardShortcutsDialogProps) {
  const [query, setQuery] = useState("");

  useShortcut({ key: "Escape", when: () => open }, () => onClose());

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return shortcuts;
    return shortcuts.filter(
      (s) => s.label.toLowerCase().includes(q) || s.keys.toLowerCase().includes(q)
    );
  }, [shortcuts, query]);

  if (!open) return null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      unstyledBody
      className="request-modal request-modal--info request-modal--md kbd-shortcuts-panel"
      ariaLabel="Keyboard shortcuts"
    >
      <header className="kbd-shortcuts-header">
        <h2 id="kbd-title" className="kbd-shortcuts-title">Keyboard shortcuts</h2>
        <button className="kbd-shortcuts-close" onClick={onClose} aria-label="Close">
          ✕
        </button>
      </header>
      <input
        type="search"
        className="kbd-shortcuts-search"
        placeholder="Search shortcuts..."
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        autoFocus
        aria-label="Search shortcuts"
      />
      <ul className="kbd-shortcuts-list">
        {filtered.length === 0 && (
          <li className="kbd-shortcuts-empty">No matching shortcuts found</li>
        )}
        {filtered.map((s) => (
          <li key={s.id} className="kbd-shortcuts-item">
            <span className="kbd-shortcuts-label">{s.label}</span>
            <kbd className="kbd-shortcuts-keys">{s.keys}</kbd>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
