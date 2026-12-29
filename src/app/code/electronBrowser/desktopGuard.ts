/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { z } from "zod";
import { product } from "../../platform/environment/common/product";

// Disable Zod v4's `new Function("")` JIT probe under our strict renderer CSP (no `unsafe-eval`).
z.config({ jitless: true });

type DesktopWindow = Window & {
  api?: unknown;
  __APP_BROWSER_BLOCKED__?: boolean;
};

export function enforceElectronDesktopHost(): void {
  const win = typeof window !== "undefined" ? (window as unknown as DesktopWindow) : undefined;
  const isElectron = Boolean(
    win?.api ||
      (typeof navigator !== "undefined" && navigator.userAgent?.includes("Electron")),
  );
  if (isElectron || typeof document === "undefined") return;

  if (win) win.__APP_BROWSER_BLOCKED__ = true;
  const showBlockedScreen = (): void => {
    if (!document.body) return;
    const brand = product.nameShort;
    const root = document.createElement("div");
    root.style.cssText =
      "display:flex;height:100vh;width:100vw;align-items:center;justify-content:center;background:var(--wb-bg-primary);color:var(--wb-text-strong);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;text-align:center;padding:24px;box-sizing:border-box;user-select:none;";
    const card = document.createElement("div");
    card.style.cssText =
      "max-width:560px;padding:40px 32px;border-radius:14px;background:var(--wb-card-bg);box-shadow:var(--wb-card-shadow);";
    const img = document.createElement("img");
    img.src = "./assets/appLogo.svg";
    img.alt = brand;
    img.draggable = false;
    img.style.cssText = "width:76px;height:76px;margin-bottom:20px;pointer-events:none;-webkit-user-drag:none;";
    const heading = document.createElement("h1");
    heading.textContent = `${brand} Desktop Application`;
    heading.style.cssText = "font-size:22px;margin:0 0 12px;font-weight:600;color:var(--wb-text-strong);letter-spacing:-0.02em;";
    const desc = document.createElement("p");
    desc.style.cssText = "font-size:14px;line-height:1.6;color:var(--wb-text-light);margin:0;";
    desc.append(
      document.createTextNode(`${brand} is architected exclusively as a native desktop application.`),
      document.createElement("br"),
      document.createTextNode("It cannot be run inside a web browser or served via localhost."),
    );
    card.append(img, heading, desc);
    root.append(card);
    document.body.replaceChildren(root);
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", showBlockedScreen);
  } else {
    showBlockedScreen();
  }
}

enforceElectronDesktopHost();
