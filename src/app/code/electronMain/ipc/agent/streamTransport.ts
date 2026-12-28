/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { MessageChannelMain, type BrowserWindow, type MessagePortMain } from "electron";

export interface NinsorAgentStreamBatch {
  version: 1;
  events: readonly unknown[];
}

export interface NinsorAgentStreamTransport {
  attach(win: BrowserWindow): boolean;
  isAttached(): boolean;
  publish(payload: unknown): void;
  flush(): void;
  close(): void;
}

const STREAM_CHANNEL = "app://pi-stream-port";
const BATCH_WINDOW_MS = 16;
const MAX_BUFFERED_EVENTS = 4096;

export function createNinsorStreamTransport(options?: {
  onPostError?: (events: readonly unknown[], error: unknown) => void;
}): NinsorAgentStreamTransport {
  let port: MessagePortMain | null = null;
  let buffered: unknown[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;

  const clearTimer = (): void => {
    if (timer === null) return;
    clearTimeout(timer);
    timer = null;
  };

  const post = (events: readonly unknown[]): void => {
    if (!port || events.length === 0) return;
    const batch: NinsorAgentStreamBatch = { version: 1, events };
    try {
      port.postMessage(batch);
    } catch (error) {
      port = null;
      options?.onPostError?.(events, error);
    }
  };

  const flush = (): void => {
    clearTimer();
    if (buffered.length === 0) return;
    const events = buffered;
    buffered = [];
    post(events);
  };

  return {
    attach(win): boolean {
      if (win.isDestroyed() || win.webContents.isDestroyed()) return false;
      const channel = new MessageChannelMain();
      if (port) {
        try { port.close(); } catch {   }
      }
      port = channel.port1;
      port.once("close", () => {
        if (port === channel.port1) port = null;
      });
      try {
        channel.port1.start();
        win.webContents.postMessage(STREAM_CHANNEL, undefined, [channel.port2]);
        return true;
      } catch {
        port = null;
        try { channel.port1.close(); } catch {   }
        return false;
      }
    },
    isAttached(): boolean {
      return port !== null;
    },
    publish(payload): void {
      if (!port) return;
      buffered.push(payload);
      if (buffered.length >= MAX_BUFFERED_EVENTS) {
        flush();
        return;
      }
      if (timer === null) timer = setTimeout(flush, BATCH_WINDOW_MS);
    },
    flush,
    close(): void {
      clearTimer();
      buffered = [];
      if (port) {
        try { port.close(); } catch {   }
      }
      port = null;
    },
  };
}

export const PI_STREAM_CHANNEL = STREAM_CHANNEL;
export const PI_STREAM_BATCH_WINDOW_MS = BATCH_WINDOW_MS;
