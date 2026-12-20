/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { BrowserWindow } from "electron";
import { sendSafe } from "../collaboration/sendSafe";

export type DomainChangeKind =
  | "sessions"
  | "plugins"
  | "commands"
  | "memory"
  | "agents"
  | "audit"
  | "policy"
  | "notify-channels"
  | "calendar"
  | "browser-app";

let getWindowFn: (() => BrowserWindow | null) | null = null;

export function bindDomainEventWindow(getWindow: () => BrowserWindow | null): void {
  getWindowFn = getWindow;
}

export function emitDomainChanged(domain: DomainChangeKind): void {
  const win = getWindowFn?.();
  if (!win || win.isDestroyed()) return;
  sendSafe(win, "domain://changed", { domain, at: Date.now() });
}
