/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type ConversationDensityMode = "compact" | "default" | "detailed";

export interface ShortcutBinding {
  key: string;
  action: string;
}

const FONT_SIZE_KEY = "ninide.fontSize";
const SHORTCUTS_KEY = "ninide.shortcuts";
const CONVERSATION_DENSITY_KEY = "ninide.conversationDensity";

const DISMISSIBLE_KEY_PREFIXES = [
  "ninide.dismissed.",
  "ninide.dontAsk.",
  "ninide.tour.",
  "ninide.onboarding.",
];

export const DEFAULT_SHORTCUTS: ShortcutBinding[] = [
  { key: "Ctrl/Cmd + N", action: "New Task" },
  { key: "Ctrl/Cmd + K", action: "Search Sessions" },
  { key: "Ctrl/Cmd + ,", action: "Open Settings" },
  { key: "Ctrl/Cmd + B", action: "Toggle Sidebar" },
  { key: "Ctrl/Cmd + F", action: "Search Inside Settings" },
  { key: "Ctrl/Cmd + Enter", action: "Send Message" },
  { key: "Shift + Enter", action: "New Line" },
  { key: "Esc", action: "Stop Generating / Close Page" },
  { key: "/ ", action: "Trigger Skill / Command Completion" },
  { key: "@ ", action: "Reference File in Context" },
];

function safeReadStorage(key: string): string | null {
  try {
    return typeof window !== "undefined" ? window.localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeWriteStorage(key: string, value: string): void {
  try {
    if (typeof window !== "undefined") window.localStorage.setItem(key, value);
  } catch {
    /* ignore storage quota failures */
  }
}

export function getFontSize(): number {
  const raw = safeReadStorage(FONT_SIZE_KEY);
  const parsed = raw ? Number(raw) : NaN;
  return Number.isFinite(parsed) && parsed >= 11 && parsed <= 18 ? parsed : 13;
}

export function setFontSize(size: number): number {
  const clamped = Math.min(18, Math.max(11, Math.round(size)));
  safeWriteStorage(FONT_SIZE_KEY, String(clamped));
  if (typeof document !== "undefined") {
    document.documentElement.style.setProperty("--ninide-font-size", `${clamped}px`);
    if (document.body) document.body.style.fontSize = `${clamped}px`;
  }
  return clamped;
}

export function getConversationDensity(): ConversationDensityMode {
  const raw = safeReadStorage(CONVERSATION_DENSITY_KEY);
  if (raw === "compact" || raw === "default" || raw === "detailed") return raw;
  return "detailed";
}

export function setConversationDensity(mode: ConversationDensityMode): void {
  safeWriteStorage(CONVERSATION_DENSITY_KEY, mode);
  if (typeof document !== "undefined") {
    document.documentElement.dataset.conversationDensity = mode;
    window.dispatchEvent(new CustomEvent("ninide:conversation-density-changed", { detail: { mode } }));
  }
}

export function initializeSettingsPreferences(): void {
  setFontSize(getFontSize());
  if (typeof document !== "undefined") {
    document.documentElement.dataset.conversationDensity = getConversationDensity();
  }
}

export function getSavedShortcuts(): ShortcutBinding[] {
  const raw = safeReadStorage(SHORTCUTS_KEY);
  if (!raw) return DEFAULT_SHORTCUTS;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : DEFAULT_SHORTCUTS;
  } catch {
    return DEFAULT_SHORTCUTS;
  }
}

export function saveShortcuts(bindings: ShortcutBinding[]): void {
  safeWriteStorage(SHORTCUTS_KEY, JSON.stringify(bindings));
}

export function listDismissedDialogKeys(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key && DISMISSIBLE_KEY_PREFIXES.some((prefix) => key.startsWith(prefix))) {
        keys.push(key);
      }
    }
    return keys;
  } catch {
    return [];
  }
}

export function resetDismissedDialogs(): number {
  const keys = listDismissedDialogKeys();
  if (typeof window === "undefined") return 0;
  try {
    for (const key of keys) window.localStorage.removeItem(key);
    window.dispatchEvent(new CustomEvent("ninide:dialogs-reset", { detail: { count: keys.length } }));
    return keys.length;
  } catch {
    return 0;
  }
}
