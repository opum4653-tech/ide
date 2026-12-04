/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { BrowserWindow, nativeTheme } from "electron";
import { buildOverlayHtml } from "./overlayTemplate";
import type { BrowserViewportBounds } from "./types";

export interface BrowserOverlayCursor {
  x: number;
  y: number;
  pulse?: number;
  label?: string;
  dragFromX?: number;
  dragFromY?: number;
}

export class BrowserLockOverlay {
  private win: BrowserWindow | null = null;
  private parentWin: BrowserWindow | null = null;
  private lastThemeSync = 0;
  private domReady = false;
  private activeLocked = false;
  private syncEpoch = 0;
  private pendingTargetBounds: BrowserViewportBounds | null = null;
  private queuedCursor: BrowserOverlayCursor | null = null;

  constructor(private readonly onStopRequested: () => void) {}

  private ensureWindow(parent: BrowserWindow): BrowserWindow | null {
    if (parent.isDestroyed()) return null;
    if (this.win && !this.win.isDestroyed()) {
      if (this.parentWin !== parent) {
        try {
          this.win.setParentWindow(parent);
          this.parentWin = parent;
        } catch {
          this.destroy();
        }
      }
      if (this.win && !this.win.isDestroyed()) return this.win;
    }

    const overlay = new BrowserWindow({
      parent,
      width: 200,
      height: 200,
      frame: false,
      transparent: true,
      backgroundColor: "rgba(0, 0, 0, 0)",
      focusable: false,
      skipTaskbar: true,
      hasShadow: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      closable: false,
      show: false,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    this.win = overlay;
    this.parentWin = parent;
    this.domReady = false;
    this.lastThemeSync = 0;

    overlay.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    overlay.webContents.on("will-navigate", (ev) => ev.preventDefault());
    overlay.webContents.on("did-finish-load", () => {
      if (this.win !== overlay || overlay.isDestroyed()) return;
      this.domReady = true;
      const myEpoch = this.syncEpoch;
      if (!this.activeLocked || !this.pendingTargetBounds) {
        this.forceHideWindow(overlay);
        return;
      }
      void this.syncThemeVars(parent, overlay, true).finally(() => {
        if (this.win !== overlay || overlay.isDestroyed()) return;
        if (this.syncEpoch !== myEpoch || !this.activeLocked || !this.pendingTargetBounds) {
          this.forceHideWindow(overlay);
          return;
        }
        overlay.setBounds(this.pendingTargetBounds);
        overlay.showInactive();
        if (this.queuedCursor) {
          this.pushCursorScript(overlay, this.queuedCursor);
        }
      });
    });
    overlay.webContents.on("did-navigate-in-page", (_ev, url) => {
      if (/#stop-\d+/.test(url)) {
        this.onStopRequested();
      }
    });
    overlay.once("closed", () => {
      if (this.win === overlay) {
        this.win = null;
        this.parentWin = null;
        this.domReady = false;
      }
    });

    void overlay.loadURL(buildOverlayHtml(nativeTheme.shouldUseDarkColors)).catch(() => {});
    return overlay;
  }

  private forceHideWindow(overlay: BrowserWindow): void {
    try {
      if (!overlay.isDestroyed()) {
        overlay.hide();
      }
    } catch {
      // ignore hide errors on closing windows
    }
  }

  private pushCursorScript(overlay: BrowserWindow, cursor: BrowserOverlayCursor | null): void {
    if (!this.domReady || overlay.isDestroyed()) return;
    void overlay.webContents
      .executeJavaScript(`window.__setAgentCursor && window.__setAgentCursor(${JSON.stringify(cursor)})`)
      .catch(() => {});
  }

  private async syncThemeVars(host: BrowserWindow, overlay: BrowserWindow, force = false): Promise<void> {
    if (host.isDestroyed() || overlay.isDestroyed()) return;
    const now = Date.now();
    if (!force && now - this.lastThemeSync < 250) return;
    this.lastThemeSync = now;
    try {
      const vars = (await host.webContents.executeJavaScript(`(() => {
        const s = getComputedStyle(document.documentElement);
        return {
          cardBg: s.getPropertyValue("--wb-card-bg").trim(),
          border: s.getPropertyValue("--wb-composer-border").trim() || s.getPropertyValue("--wb-border-default").trim(),
          text: s.getPropertyValue("--wb-text-medium").trim(),
          stopBg: s.getPropertyValue("--wb-bg-pill-active").trim() || s.getPropertyValue("--wb-accent").trim(),
          stopFg: s.getPropertyValue("--wb-pill-active-fg").trim() || s.getPropertyValue("--wb-accent-fg").trim(),
          tipBg: s.getPropertyValue("--vscode-menu-background").trim() || s.getPropertyValue("--wb-bg-primary").trim(),
          tipFg: s.getPropertyValue("--vscode-menu-foreground").trim() || s.getPropertyValue("--wb-text-strong").trim(),
          ripple: s.getPropertyValue("--wb-accent").trim(),
        };
      })()`)) as Record<string, string> | null;
      if (!vars || overlay.isDestroyed()) return;
      await overlay.webContents.executeJavaScript(`(() => {
        const r = document.documentElement.style;
        if (${JSON.stringify(vars.cardBg)}) r.setProperty("--ov-card-bg", ${JSON.stringify(vars.cardBg)});
        if (${JSON.stringify(vars.border)}) r.setProperty("--ov-border", ${JSON.stringify(vars.border)});
        if (${JSON.stringify(vars.text)}) r.setProperty("--ov-text", ${JSON.stringify(vars.text)});
        if (${JSON.stringify(vars.stopBg)}) r.setProperty("--ov-stop-bg", ${JSON.stringify(vars.stopBg)});
        if (${JSON.stringify(vars.stopFg)}) r.setProperty("--ov-stop-fg", ${JSON.stringify(vars.stopFg)});
        if (${JSON.stringify(vars.tipBg)}) r.setProperty("--ov-tip-bg", ${JSON.stringify(vars.tipBg)});
        if (${JSON.stringify(vars.tipFg)}) r.setProperty("--ov-tip-fg", ${JSON.stringify(vars.tipFg)});
        if (${JSON.stringify(vars.ripple)}) r.setProperty("--ov-ripple", ${JSON.stringify(vars.ripple)});
      })()`);
    } catch {
      // Ignore theme sync failures if host/overlay is reloading
    }
  }

  updateCursor(cursor: BrowserOverlayCursor | null): void {
    this.queuedCursor = cursor;
    if (!this.activeLocked || !this.win || this.win.isDestroyed()) return;
    this.pushCursorScript(this.win, cursor);
  }

  sync(
    host: BrowserWindow | null,
    localBounds: BrowserViewportBounds,
    visible: boolean,
    lockedByAgent: boolean,
  ): void {
    if (!host || host.isDestroyed() || !visible || !lockedByAgent || localBounds.width < 40 || localBounds.height < 40) {
      this.hide();
      return;
    }
    this.activeLocked = true;
    this.syncEpoch += 1;
    const myEpoch = this.syncEpoch;

    const overlay = this.ensureWindow(host);
    if (!overlay || overlay.isDestroyed()) return;

    const content = host.getContentBounds();
    const targetBounds: BrowserViewportBounds = {
      x: Math.round(content.x + localBounds.x),
      y: Math.round(content.y + localBounds.y),
      width: Math.max(40, Math.round(localBounds.width)),
      height: Math.max(40, Math.round(localBounds.height)),
    };
    this.pendingTargetBounds = targetBounds;
    overlay.setBounds(targetBounds);

    if (this.domReady) {
      void this.syncThemeVars(host, overlay).finally(() => {
        if (this.win !== overlay || overlay.isDestroyed()) return;
        if (this.syncEpoch !== myEpoch || !this.activeLocked || !this.pendingTargetBounds) {
          this.forceHideWindow(overlay);
          return;
        }
        if (!overlay.isVisible()) overlay.showInactive();
      });
    }
  }

  hide(): void {
    this.syncEpoch += 1;
    this.activeLocked = false;
    this.pendingTargetBounds = null;
    this.queuedCursor = null;
    if (this.win && !this.win.isDestroyed()) {
      this.pushCursorScript(this.win, null);
      this.forceHideWindow(this.win);
    }
  }

  destroy(): void {
    this.syncEpoch += 1;
    this.activeLocked = false;
    this.pendingTargetBounds = null;
    this.queuedCursor = null;
    const cur = this.win;
    this.win = null;
    this.parentWin = null;
    this.domReady = false;
    if (cur && !cur.isDestroyed()) {
      try {
        cur.destroy();
      } catch {
        // ignore close error
      }
    }
  }
}
