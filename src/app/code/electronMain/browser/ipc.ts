/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain, type BrowserWindow } from "electron";
import { assertMainFrameSender, assertPlainRecordOrUndefined } from "../ipc/senderValidation";
import {
  getExternalBrowserBridgeStatus,
  getExternalBrowserController,
  getExternalBrowserSettings,
  updateExternalBrowserSettings,
} from "./external";
import type { BrowserSettings } from "./settings";

let registered = false;

/**
 * Registers the browser IPC surface. NinIDE has no built-in browser: every web page opens in the
 * user's official browser (Chromium, Chrome, Edge, Brave or a custom executable) through the
 * Playwright-driven browser backend. The bundled browser extension remains optional.
 */
export function registerBrowserIpc(getWindow: () => BrowserWindow | null): void {
  if (registered) return;
  registered = true;

  const registerBrowserHandler = <TResult = unknown>(
    channel: string,
    fn: (args: Record<string, unknown>) => TResult | Promise<TResult>,
  ): void => {
    ipcMain.handle(channel, (event, rawArgs: unknown) => {
      assertMainFrameSender(event, getWindow, channel);
      const args = assertPlainRecordOrUndefined(rawArgs, `${channel} payload`);
      return fn(args);
    });
  };

  registerBrowserHandler("browser:get-settings", () => getExternalBrowserSettings());
  registerBrowserHandler("browser:update-settings", (p) =>
    updateExternalBrowserSettings(
      (p.settings && typeof p.settings === "object" && !Array.isArray(p.settings)
        ? p.settings
        : {}) as Partial<BrowserSettings>,
    ),
  );
  registerBrowserHandler("browser:open-external", async (p) => {
    const url = typeof p.url === "string" ? p.url.trim() : "";
    if (!url) return { ok: false };
    const result = await getExternalBrowserController().openUrl(url);
    return { ok: result.ok };
  });
  registerBrowserHandler("browser:get-bridge-status", () => getExternalBrowserBridgeStatus());
  registerBrowserHandler("browser:open-extension-setup", () => getExternalBrowserController().openExtensionSetup());
}
