/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isElectronBridgeUnavailable } from "@/lib/platform/electronApi";

export const DEFAULT_IDLE_GRACE_MS = 30_000;

export interface AgentEventConnectionOptions {

  subscribe: () => Promise<() => void>;

  onResubscribed?: () => void;

  onClosed?: () => void;
   
  idleGraceMs?: number;
}

export interface AgentEventConnection {

  ensureConnected(): Promise<void>;

  markBusy(): void;

  markIdle(): void;
   
  close(): void;

  nextRunId(): number;
   
  readonly hasConnected: boolean;
}

export function createAgentEventConnection(
  options: AgentEventConnectionOptions,
): AgentEventConnection {
  const idleGraceMs = options.idleGraceMs ?? DEFAULT_IDLE_GRACE_MS;
  let unlisten: (() => void) | null = null;
  let graceTimer: ReturnType<typeof setTimeout> | null = null;
  let _hasConnected = false;
  let _runId = 0;

  const cancelGrace = (): void => {
    if (graceTimer !== null) {
      clearTimeout(graceTimer);
      graceTimer = null;
    }
  };

  const closeNow = (): void => {
    cancelGrace();
    const handle = unlisten;
    unlisten = null;
    if (handle) {
      try {
        handle();
      } catch {
         
      }
    }
  };

  const armGrace = (): void => {
    cancelGrace();
    if (!unlisten) return;
    graceTimer = setTimeout(() => {
      graceTimer = null;
      closeNow();
      options.onClosed?.();
    }, idleGraceMs);
  };

  return {
    get hasConnected() {
      return _hasConnected;
    },

    async ensureConnected() {
      if (unlisten) return;
      try {
        const handle = await options.subscribe();
        unlisten = () => {
          try {
            handle();
          } catch {
             
          }
        };
        _hasConnected = true;
        cancelGrace();
        options.onResubscribed?.();
      } catch (err) {
        if (isElectronBridgeUnavailable(err)) {
          throw err;
        }
        throw err;
      }
    },

    markBusy() {
      cancelGrace();
      if (!unlisten) {
        void this.ensureConnected().catch(() => {
           
        });
      }
    },

    markIdle() {
      if (!unlisten) return;
      armGrace();
    },

    close() {
      closeNow();
    },

    nextRunId() {
      _runId += 1;
      return _runId;
    },
  };
}

export function anyBusy(...signals: boolean[]): boolean {
  return signals.some(Boolean);
}
