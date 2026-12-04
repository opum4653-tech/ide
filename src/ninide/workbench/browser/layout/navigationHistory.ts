/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { SettingsSection } from "../app/types";

export interface NavigationLocation {
  placeholderView: string | null;
  sessionId: string | null;
  settingsSection: SettingsSection;
}

export interface NavigationHistory {
  entries: NavigationLocation[];
  index: number;
}

export function createNavigationHistory(initial: NavigationLocation): NavigationHistory {
  return { entries: [initial], index: 0 };
}

export function sameNavigationLocation(a: NavigationLocation, b: NavigationLocation): boolean {
  return a.placeholderView === b.placeholderView
    && a.sessionId === b.sessionId
    && (a.placeholderView !== "Settings" || a.settingsSection === b.settingsSection);
}

export function pushNavigationLocation(
  history: NavigationHistory,
  location: NavigationLocation,
): NavigationHistory {
  if (sameNavigationLocation(history.entries[history.index], location)) return history;

  const entries = history.entries.slice(0, history.index + 1);
  entries.push(location);
  return { entries, index: entries.length - 1 };
}

export function moveNavigationHistory(
  history: NavigationHistory,
  offset: -1 | 1,
): { history: NavigationHistory; location: NavigationLocation | null } {
  const index = history.index + offset;
  if (index < 0 || index >= history.entries.length) {
    return { history, location: null };
  }
  return { history: { ...history, index }, location: history.entries[index] };
}
