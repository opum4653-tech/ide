/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { product } from "../../platform/product/common/product";

interface DesktopWindow extends Window {
  process?: { type?: string };
  electron?: unknown;
  __ELECTRON_BRIDGE__?: unknown;
  __APP_BROWSER_BLOCKED__?: boolean;
}

export function enforceElectronDesktopHost(): void {
  const win = typeof window !== "undefined" ? (window as DesktopWindow) : undefined;
  const isElectron = Boolean(
    win?.process?.type === "renderer" ||
      (typeof navigator !== "undefined" && navigator.userAgent?.includes("Electron")) ||
      win?.electron ||
      win?.__ELECTRON_BRIDGE__,
  );
  if (isElectron || typeof document === "undefined") return;

  if (win) win.__APP_BROWSER_BLOCKED__ = true;
  const showBlockedScreen = (): void => {
    if (!document.body) return;
    const brand = product.nameShort;
    document.body.innerHTML = [
      '<div style="display:flex;height:100vh;width:100vw;align-items:center;justify-content:center;background:var(--wb-bg-primary);color:var(--wb-text-strong);font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,sans-serif;text-align:center;padding:24px;box-sizing:border-box;user-select:none;">',
      '  <div style="max-width:560px;padding:40px 32px;border-radius:14px;background:var(--wb-card-bg);border:1px solid var(--wb-border-default);box-shadow:var(--wb-shadow-md);">',
      `    <img src="./assets/appLogo.svg" alt="${brand}" style="width:76px;height:76px;margin-bottom:20px;pointer-events:none;-webkit-user-drag:none;" draggable="false" />`,
      `    <h1 style="font-size:22px;margin:0 0 12px;font-weight:600;color:var(--wb-text-strong);letter-spacing:-0.02em;">${brand} Desktop Application</h1>`,
      '    <p style="font-size:14px;line-height:1.6;color:var(--wb-text-light);margin:0;">',
      `      ${brand} is architected exclusively as a native desktop application.<br />It cannot be run inside a web browser or served via localhost.`,
      "    </p>",
      "  </div>",
      "</div>",
    ].join("");
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", showBlockedScreen);
  } else {
    showBlockedScreen();
  }
}

enforceElectronDesktopHost();
