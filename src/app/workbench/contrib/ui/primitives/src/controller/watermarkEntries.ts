/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { product } from "@app/product";

export type WatermarkSurfaceKind =
  | "editor"
  | "chat"
  | "terminal"
  | "sidebar"
  | "sidepanel"
  | "review"
  | "startup"
  | "panel";

export interface WatermarkEntry {
  id: string;
  label: string;
  keys?: readonly string[];
}

export function resolveWatermarkBrandLabel(): string {
  return product.nameShort;
}

const DEFAULT_SURFACE_ENTRIES: Record<WatermarkSurfaceKind, readonly WatermarkEntry[]> = {
  editor: [
    { id: "commands", label: "Show All Commands", keys: ["Ctrl", "Shift", "P"] },
    { id: "search", label: "Search Workspace", keys: ["Ctrl", "F"] },
    { id: "terminal", label: "Toggle Terminal", keys: ["Ctrl", "`"] },
  ],
  chat: [
    { id: "context", label: "Reference files", keys: ["@"] },
    { id: "slash", label: "Slash commands", keys: ["/"] },
    { id: "newChat", label: "New conversation", keys: ["Ctrl", "N"] },
  ],
  terminal: [
    { id: "toggle", label: "Toggle Terminal", keys: ["Ctrl", "`"] },
    { id: "find", label: "Find in Terminal", keys: ["Ctrl", "F"] },
  ],
  sidebar: [
    { id: "settings", label: "Open Settings", keys: ["Ctrl", ","] },
  ],
  sidepanel: [
    { id: "close", label: "Close Panel", keys: ["Esc"] },
  ],
  review: [
    { id: "accept", label: "Review modified files", keys: ["Ctrl", "Shift", "G"] },
  ],
  startup: [
    { id: "openFolder", label: "Open Project", keys: ["Ctrl", "O"] },
    { id: "settings", label: "Settings", keys: ["Ctrl", ","] },
  ],
  panel: [
    { id: "commands", label: "Show All Commands", keys: ["Ctrl", "Shift", "P"] },
  ],
};

export function resolveDefaultWatermarkEntries(surface: WatermarkSurfaceKind): readonly WatermarkEntry[] {
  return DEFAULT_SURFACE_ENTRIES[surface] ?? DEFAULT_SURFACE_ENTRIES.panel;
}
