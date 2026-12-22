/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { loadBrowserSettings, normalizeBrowserSettings, saveBrowserSettings, type BrowserSettings } from "../settings";
import { ExternalBrowserController } from "./controller";
import type { BridgeStatus } from "./types";

let singleton: ExternalBrowserController | null = null;
let settings: BrowserSettings = loadBrowserSettings();

function currentSettings(): BrowserSettings {
  return { ...settings };
}

export function getExternalBrowserSettings(): BrowserSettings {
  return { ...settings };
}

export function updateExternalBrowserSettings(patch: Partial<BrowserSettings>): BrowserSettings {
  settings = saveBrowserSettings(normalizeBrowserSettings({ ...settings, ...patch }));
  return { ...settings };
}

export function getExternalBrowserController(): ExternalBrowserController {
  if (!singleton) {
    singleton = new ExternalBrowserController({ getSettings: currentSettings });
  }
  return singleton;
}

export function getExternalBrowserBridgeStatus(): Promise<BridgeStatus> {
  return getExternalBrowserController().getStatus();
}

export function dispatchExternalBrowserAction(
  action: string,
  params: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  return getExternalBrowserController().dispatch(action, params);
}

export type { BridgeStatus } from "./types";
