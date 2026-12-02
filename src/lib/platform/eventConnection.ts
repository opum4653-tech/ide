/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { listen, type UnlistenFn } from "@/lib/platform/electronApi";
import { isElectronBridgeUnavailable } from "@/lib/platform/electronApi";

export type AgentEventConnectionStatus = "ready" | "ready_timeout" | "startup_error" | "closed";

export class AgentEventConnectionError extends Error {
  readonly status: AgentEventConnectionStatus;
  constructor(status: AgentEventConnectionStatus, message?: string) {
    super(
      message ??
        (status === "ready_timeout"
          ? "Timed out starting the agent session. Please try again."
          : "Failed to connect to the agent event stream. Please try again."),
    );
    this.name = "AgentEventConnectionError";
    this.status = status;
  }
}

export interface AgentEventConnectionOptions {
   
  onEvent: (event: unknown) => void;
   
  shouldMaintain: () => boolean;
   
  readinessTimeoutMs: number;
   
  reconnectDelayMs: number;
   
  onUnexpectedError?: (error: unknown) => void;
}

export const EVENT_STREAM_READY_TIMEOUT_MS = 60_000;
 
export const EVENT_STREAM_RECONNECT_DELAY_MS = 1_000;

interface Connection {
  unlisten: UnlistenFn | null;
  ready: boolean;
}

export class AgentEventConnection {
  private current: Connection | null = null;
  private retry: { timer: ReturnType<typeof setTimeout> | null } = { timer: null };
  private retryGeneration = 0;

  constructor(private readonly options: AgentEventConnectionOptions) {}

  get isConnected(): boolean {
    return this.current !== null && this.current.ready;
  }

  async ensureConnected(): Promise<UnlistenFn> {
    if (this.current && this.current.ready) return this.current.unlisten!;
    if (!this.options.shouldMaintain()) {
      throw new AgentEventConnectionError("closed", "Caller opted out of the connection.");
    }
    return this.open();
  }

  close(): void {
    this.stopRetrying();
    if (this.current) {
      try {
        this.current.unlisten?.();
      } catch {
         
      }
      this.current = null;
    }
  }

  scheduleRetry(): void {
    this.stopRetrying();
    const myGen = this.retryGeneration;
    this.retry.timer = setTimeout(() => {
      this.retry.timer = null;
      if (myGen !== this.retryGeneration) return;
      if (!this.options.shouldMaintain()) return;
      try {
        void this.open().catch((err) => {
          if (isElectronBridgeUnavailable(err)) {
            this.options.onUnexpectedError?.(err);
            return;
          }
          if (err instanceof AgentEventConnectionError && err.status === "startup_error") {
            this.options.onUnexpectedError?.(err);
            return;
          }
           
          this.scheduleRetry();
        });
      } catch (e) {
        this.options.onUnexpectedError?.(e);
      }
    }, this.options.reconnectDelayMs);
  }

  private stopRetrying(): void {
    if (this.retry.timer !== null) {
      clearTimeout(this.retry.timer);
      this.retry.timer = null;
    }
    this.retryGeneration += 1;
  }

  private async open(): Promise<UnlistenFn> {
    this.close();
    let ready = false;
    let unlisten: UnlistenFn | null = null;
    const conn: Connection = { unlisten: null, ready: false };

    const readyTimer = setTimeout(() => {
      if (!ready) {
         
        try {
          unlisten?.();
        } catch {
           
        }
        if (this.current === conn) this.current = null;
        throw new AgentEventConnectionError("ready_timeout");
      }
    }, this.options.readinessTimeoutMs);

    try {
      unlisten = await listen("pi://update", (event: unknown) => {
        const payload = (event as { payload?: unknown } | undefined)?.payload ?? event;
        if (!ready) {
          ready = true;
          conn.ready = true;
          clearTimeout(readyTimer);
        }
        try {
          this.options.onEvent(payload);
        } catch (err) {
          this.options.onUnexpectedError?.(err);
        }
      });
      conn.unlisten = unlisten;
      this.current = conn;
      return unlisten;
    } catch (err) {
      clearTimeout(readyTimer);
      if (isElectronBridgeUnavailable(err)) {
        throw new AgentEventConnectionError("closed", String(err));
      }
      throw new AgentEventConnectionError("startup_error", String(err));
    }
  }
}
