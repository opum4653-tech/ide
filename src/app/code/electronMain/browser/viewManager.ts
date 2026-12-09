/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { BrowserWindow, WebContentsView, type WebContents } from "electron";
import { product } from "@app/product";
import { BrowserLockOverlay, type BrowserOverlayCursor } from "./lockOverlay";
import type { BrowserViewportBounds } from "./types";

export class BrowserViewManager {
  private dockedBounds: BrowserViewportBounds = { x: 0, y: 0, width: 0, height: 0 };
  private dockedVisible = false;
  private overlayHidden = false;
  private agentLocked = false;
  private attachedView: WebContentsView | null = null;
  private attachedWindow: BrowserWindow | null = null;
  private detachedWindow: BrowserWindow | null = null;
  private readonly lockOverlay: BrowserLockOverlay;

  constructor(
    private readonly getMainWindow: () => BrowserWindow | null,
    onStopAgent?: () => void,
  ) {
    this.lockOverlay = new BrowserLockOverlay(() => onStopAgent?.());
  }

  setAgentLocked(locked: boolean): void {
    this.agentLocked = locked;
    if (!locked) {
      this.lockOverlay.hide();
    }
  }

  forceHideLockOverlay(): void {
    this.agentLocked = false;
    this.lockOverlay.hide();
  }

  updateAgentCursor(cursor: BrowserOverlayCursor | null, tabZoomFactor = 1): void {
    if (!cursor) {
      this.lockOverlay.updateCursor(null);
      return;
    }
    const z = Math.max(0.25, tabZoomFactor || 1);
    this.lockOverlay.updateCursor({
      ...cursor,
      x: Math.round(cursor.x * z),
      y: Math.round(cursor.y * z),
      ...(typeof cursor.dragFromX === "number" ? { dragFromX: Math.round(cursor.dragFromX * z) } : {}),
      ...(typeof cursor.dragFromY === "number" ? { dragFromY: Math.round(cursor.dragFromY * z) } : {}),
    });
  }

  isDetached(): boolean {
    return Boolean(this.detachedWindow && !this.detachedWindow.isDestroyed());
  }

  getDetachedWindow(): BrowserWindow | null {
    return this.isDetached() ? this.detachedWindow : null;
  }

  setDockedBounds(bounds: BrowserViewportBounds, visible: boolean): void {
    this.dockedBounds = {
      x: Math.max(0, Math.round(bounds.x)),
      y: Math.max(0, Math.round(bounds.y)),
      width: Math.max(0, Math.round(bounds.width)),
      height: Math.max(0, Math.round(bounds.height)),
    };
    this.dockedVisible = visible;
  }

  setOverlayHidden(hidden: boolean): void {
    this.overlayHidden = hidden;
  }

  isAttachedVisible(): boolean {
    if (this.isDetached()) return true;
    return this.dockedVisible && !this.overlayHidden && this.dockedBounds.width >= 20 && this.dockedBounds.height >= 20;
  }

  syncActiveView(activeView: WebContentsView | null, onDetachedClosed?: () => void): void {
    if (this.isDetached()) {
      this.detachFromMain();
      const dWin = this.detachedWindow!;
      if (activeView && !activeView.webContents.isDestroyed()) {
        if (this.attachedView && this.attachedView !== activeView) {
          try {
            dWin.contentView.removeChildView(this.attachedView);
          } catch {
            // ignore
          }
        }
        if (!dWin.contentView.children.includes(activeView)) {
          dWin.contentView.addChildView(activeView);
        }
        const [w, h] = dWin.getContentSize();
        const detachedBounds = { x: 0, y: 0, width: Math.max(100, w), height: Math.max(100, h) };
        activeView.setVisible(true);
        activeView.setBounds(detachedBounds);
        this.attachedView = activeView;
        this.lockOverlay.sync(dWin, detachedBounds, !this.overlayHidden, this.agentLocked);
      } else {
        this.lockOverlay.hide();
      }
      if (onDetachedClosed && dWin.listenerCount("closed") === 0) {
        dWin.once("closed", onDetachedClosed);
      }
      return;
    }

    const win = this.getMainWindow();
    if (!win || win.isDestroyed()) {
      this.lockOverlay.hide();
      return;
    }

    if (this.attachedView && this.attachedView !== activeView) {
      this.detachFromMain();
    }

    if (!activeView || activeView.webContents.isDestroyed() || !this.isAttachedVisible()) {
      if (this.attachedView) {
        this.attachedView.setVisible(false);
        this.detachFromMain();
      }
      this.lockOverlay.hide();
      return;
    }

    if (this.attachedWindow !== win || !win.contentView.children.includes(activeView)) {
      win.contentView.addChildView(activeView);
      this.attachedWindow = win;
    }

    const zoom = Math.max(0.25, win.webContents.getZoomFactor() || 1);
    const scaled = {
      x: Math.round(this.dockedBounds.x * zoom),
      y: Math.round(this.dockedBounds.y * zoom),
      width: Math.max(20, Math.round(this.dockedBounds.width * zoom)),
      height: Math.max(20, Math.round(this.dockedBounds.height * zoom)),
    };
    activeView.setVisible(true);
    activeView.setBounds(scaled);
    this.attachedView = activeView;
    this.lockOverlay.sync(win, scaled, this.isAttachedVisible(), this.agentLocked);
  }

  openDetachedWindow(activeView: WebContentsView | null, onClosed: () => void): boolean {
    if (this.isDetached()) {
      this.detachedWindow?.focus();
      return true;
    }
    this.detachFromMain();
    const dWin = new BrowserWindow({
      width: 1120,
      height: 760,
      minWidth: 480,
      minHeight: 360,
      title: `${product.nameShort} Browser`,
      autoHideMenuBar: true,
    });
    this.detachedWindow = dWin;
    dWin.on("resize", () => {
      if (this.attachedView && !this.attachedView.webContents.isDestroyed()) {
        const [w, h] = dWin.getContentSize();
        const detachedBounds = { x: 0, y: 0, width: Math.max(100, w), height: Math.max(100, h) };
        this.attachedView.setBounds(detachedBounds);
        this.lockOverlay.sync(dWin, detachedBounds, !this.overlayHidden, this.agentLocked);
      }
    });
    dWin.on("move", () => {
      if (this.attachedView && !this.attachedView.webContents.isDestroyed()) {
        const [w, h] = dWin.getContentSize();
        this.lockOverlay.sync(dWin, { x: 0, y: 0, width: Math.max(100, w), height: Math.max(100, h) }, !this.overlayHidden, this.agentLocked);
      }
    });
    dWin.once("closed", () => {
      this.lockOverlay.hide();
      if (this.attachedView) {
        try {
          dWin.contentView.removeChildView(this.attachedView);
        } catch {
          // ignore
        }
        this.attachedView = null;
      }
      this.detachedWindow = null;
      onClosed();
    });
    this.syncActiveView(activeView);
    return true;
  }

  closeDetachedWindow(): void {
    this.lockOverlay.hide();
    const dWin = this.detachedWindow;
    if (!dWin || dWin.isDestroyed()) {
      this.detachedWindow = null;
      return;
    }
    if (this.attachedView) {
      try {
        dWin.contentView.removeChildView(this.attachedView);
      } catch {
        // ignore
      }
      this.attachedView = null;
    }
    dWin.close();
    this.detachedWindow = null;
  }

  removeViewEverywhere(view: WebContentsView): void {
    if (this.attachedView === view) {
      this.attachedView = null;
    }
    const win = this.attachedWindow ?? this.getMainWindow();
    if (win && !win.isDestroyed()) {
      try {
        win.contentView.removeChildView(view);
      } catch {
        // ignore
      }
    }
    if (this.detachedWindow && !this.detachedWindow.isDestroyed()) {
      try {
        this.detachedWindow.contentView.removeChildView(view);
      } catch {
        // ignore
      }
    }
  }

  getActiveWebContents(view: WebContentsView | null): WebContents | null {
    if (!view || view.webContents.isDestroyed()) return null;
    return view.webContents;
  }

  dispose(): void {
    this.lockOverlay.destroy();
    this.closeDetachedWindow();
  }

  private detachFromMain(): void {
    if (!this.attachedView) return;
    const win = this.attachedWindow ?? this.getMainWindow();
    if (win && !win.isDestroyed()) {
      try {
        win.contentView.removeChildView(this.attachedView);
      } catch {
        // ignore
      }
    }
    this.attachedView = null;
    this.attachedWindow = null;
  }
}
