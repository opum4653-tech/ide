/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { globalShortcut, screen } from "electron";

const USER_TAKEOVER_DISTANCE_PX = 28;
const EMERGENCY_STOP_ACCELERATOR = "CommandOrControl+Shift+Escape";

export type InterruptReason = "user_takeover" | "emergency_stop";

export class ComputerUseInterruptMonitor {
  private interrupted = false;
  private reason: InterruptReason | undefined;
  private shortcutRegistered = false;
  private expectedCursor: { x: number; y: number } | null = null;
  private takeoverArmed = false;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private ignoreUntilMs = 0;

  startMonitoring(): void {
    this.interrupted = false;
    this.reason = undefined;
    if (!this.shortcutRegistered) {
      try {
        this.shortcutRegistered = globalShortcut.register(EMERGENCY_STOP_ACCELERATOR, () => {
          this.triggerStop("emergency_stop");
        });
      } catch {
        this.shortcutRegistered = false;
      }
    }
    if (!this.pollTimer) {
      this.expectedCursor = screen.getCursorScreenPoint();
      this.pollTimer = setInterval(() => {
        if (this.interrupted || !this.takeoverArmed || Date.now() < this.ignoreUntilMs) return;
        const current = screen.getCursorScreenPoint();
        if (!this.expectedCursor) {
          this.expectedCursor = current;
          return;
        }
        const dx = current.x - this.expectedCursor.x;
        const dy = current.y - this.expectedCursor.y;
        const dist = Math.hypot(dx, dy);
        if (dist >= USER_TAKEOVER_DISTANCE_PX) {
          this.triggerStop("user_takeover");
        }
      }, 90);
      this.pollTimer.unref?.();
    }
  }

  noteAgentCursorMove(dipX: number, dipY: number, settleMs = 320): void {
    this.expectedCursor = { x: Math.round(dipX), y: Math.round(dipY) };
    this.takeoverArmed = true;
    this.ignoreUntilMs = Date.now() + settleMs;
  }

  triggerStop(reason: InterruptReason): void {
    this.interrupted = true;
    this.reason = reason;
  }

  check(): { interrupted: boolean; reason?: InterruptReason } {
    return this.interrupted ? { interrupted: true, reason: this.reason } : { interrupted: false };
  }

  clear(): void {
    this.interrupted = false;
    this.reason = undefined;
    this.takeoverArmed = false;
    this.expectedCursor = screen.getCursorScreenPoint();
  }

  pauseMonitoring(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.takeoverArmed = false;
    this.expectedCursor = null;
  }

  dispose(): void {
    this.pauseMonitoring();
    if (this.shortcutRegistered) {
      try {
        globalShortcut.unregister(EMERGENCY_STOP_ACCELERATOR);
      } catch {
        // Ignore app shutdown errors
      }
      this.shortcutRegistered = false;
    }
  }
}
