/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  parseTruncationEvent,
  summarizeTruncationEvents,
  type TruncationEvent,
  type TruncationSummary,
} from "./truncationEventParser";

export interface TruncationPluginEvent {
  type: string;
  payload: unknown;
  timestamp?: string;
}

export type TruncationListener = (event: TruncationEvent, receivedAt: string) => void;
export type TruncationUnlisten = () => void;

export interface TruncationAccumulator {
   
  handle(event: TruncationPluginEvent): void;
   
  snapshot(): TruncationEvent[];
   
  summary(): TruncationSummary;
   
  clear(): void;
   
  subscribe(listener: TruncationListener): TruncationUnlisten;
}

export function createTruncationAccumulator(): TruncationAccumulator {
  const log: TruncationEvent[] = [];
  const listeners = new Set<TruncationListener>();
  return {
    handle(event) {
      if (!event || typeof event !== "object") return;
      if (event.type !== "session/input-truncated") return;
      const parsed = parseTruncationEvent(event.payload);
      if (!parsed) return;
      log.push(parsed);
      const receivedAt = typeof event.timestamp === "string" ? event.timestamp : new Date().toISOString();
      for (const listener of listeners) {
        try {
          listener(parsed, receivedAt);
        } catch {
           
        }
      }
    },
    snapshot() {
      return [...log];
    },
    summary() {
      return summarizeTruncationEvents(log);
    },
    clear() {
      log.length = 0;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
