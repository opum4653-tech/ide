/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { invoke } from "@app/platform/electron-api";
import { normalizePreviewUrl } from "@app/platform/browser-preview";

export type ExternalBrowserTarget = "default" | "chrome" | "edge" | "brave" | "chromium" | "custom";

export interface BrowserBridgeStatus {
  running: boolean;
  connected: boolean;
  port: number;
  token: string;
  extensionPath: string;
  browserTarget: ExternalBrowserTarget;
  engine?: "playwright";
  bridgeConnected?: boolean;
  browserExecutable?: string;
  connectedAt?: string;
  lastError?: string;
}

export interface BrowserSettingsState {
  externalBrowser: ExternalBrowserTarget;
  externalBrowserPath: string;
}

export function resolveBrowserInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed === "about:blank") return trimmed;
  const direct = normalizePreviewUrl(trimmed);
  if (direct) return direct;
  if (/^(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?(\/.*)?$/i.test(trimmed)) {
    return normalizePreviewUrl(`http://${trimmed}`) || "";
  }
  if (!/\s/.test(trimmed) && /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(trimmed)) {
    return normalizePreviewUrl(`https://${trimmed}`) || "";
  }
  return `https://duckduckgo.com/?q=${encodeURIComponent(trimmed)}`;
}

export const browserRpc = {
  getSettings: () => invoke<BrowserSettingsState>("browser:get-settings"),
  updateSettings: (settings: Partial<BrowserSettingsState>) =>
    invoke<BrowserSettingsState>("browser:update-settings", { settings }),
  openExternal: (url?: string) => invoke<{ ok: boolean }>("browser:open-external", { url }),
  getBridgeStatus: () => invoke<BrowserBridgeStatus>("browser:get-bridge-status"),
  openExtensionSetup: () =>
    invoke<{ extensionPath: string; extensionsUrl: string; browser: string }>("browser:open-extension-setup"),
};
