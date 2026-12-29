/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID, timingSafeEqual } from "node:crypto";
import WebSocket, { WebSocketServer } from "ws";

const MAX_BRIDGE_PAYLOAD_BYTES = 8 * 1024 * 1024;
const AUTH_HANDSHAKE_TIMEOUT_MS = 10_000;

function tokensEqual(expected: string, provided: unknown): boolean {
  if (typeof provided !== "string") return false;
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(provided, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

interface PendingCommand {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Local WebSocket bridge between NinIDE (main process) and the NinIDE Browser Bridge
 * extension running in the user's own browser. Listens on 127.0.0.1 only and requires
 * the per-install token in the first "hello" message.
 */
export class BrowserBridgeServer {
  private wss: WebSocketServer | null = null;
  private socket: WebSocket | null = null;
  private readonly pending = new Map<string, PendingCommand>();
  private actualPort: number;

  connected = false;
  lastError: string | undefined;
  connectedAt: string | undefined;
  onStatusChange?: (connected: boolean) => void;

  constructor(private readonly options: { port: number; token: string }) {
    this.actualPort = options.port;
  }

  get port(): number {
    return this.actualPort;
  }

  async start(): Promise<number> {
    if (this.wss) return this.actualPort;
    try {
      await new Promise<void>((resolve, reject) => {
        const wss = new WebSocketServer({
          host: "127.0.0.1",
          port: this.options.port,
          maxPayload: MAX_BRIDGE_PAYLOAD_BYTES,
        });
        const onError = (error: Error) => {
          try {
            wss.close();
          } catch {
            // ignore close failures during startup
          }
          reject(error);
        };
        wss.once("error", onError);
        wss.once("listening", () => {
          wss.off("error", onError);
          wss.on("error", (error: Error) => {
            this.lastError = error.message;
          });
          const address = wss.address();
          if (address && typeof address === "object" && typeof address.port === "number") {
            this.actualPort = address.port;
          }
          resolve();
        });
        wss.on("connection", (socket: WebSocket) => this.handleConnection(socket));
        this.wss = wss;
      });
    } catch (error) {
      this.wss = null;
      this.lastError =
        error instanceof Error && /EADDRINUSE/i.test(error.message)
          ? `Port ${this.options.port} is already in use. Close the other NinIDE window or change the bridge port.`
          : error instanceof Error
            ? error.message
            : String(error);
      throw new Error(this.lastError);
    }
    return this.actualPort;
  }

  private handleConnection(socket: WebSocket): void {
    let authed = false;
    const authTimer = setTimeout(() => {
      if (!authed) {
        try {
          socket.close(1008, "auth timeout");
        } catch {
          // ignore
        }
      }
    }, AUTH_HANDSHAKE_TIMEOUT_MS);
    authTimer.unref?.();

    socket.on("message", (raw: unknown) => {
      let msg: Record<string, any>;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      if (!msg || typeof msg !== "object") return;
      if (!authed) {
        if (msg.type !== "hello" || !tokensEqual(this.options.token, msg.token)) {
          clearTimeout(authTimer);
          this.lastError = "The extension token does not match. Copy the token from NinIDE again.";
          try {
            socket.send(JSON.stringify({ type: "error", message: this.lastError }));
          } catch {
            // ignore send errors on rejected sockets
          }
          socket.close(1008, "unauthorized");
          return;
        }
        if (this.isConnected() && this.socket !== socket) {
          clearTimeout(authTimer);
          try {
            socket.send(JSON.stringify({ type: "error", message: "Another browser extension is already connected." }));
          } catch {
            // ignore
          }
          socket.close(1008, "already connected");
          return;
        }
        clearTimeout(authTimer);
        authed = true;
        this.socket = socket;
        this.connected = true;
        this.connectedAt = new Date().toISOString();
        this.lastError = undefined;
        try {
          socket.send(JSON.stringify({ type: "welcome", app: "NinIDE" }));
        } catch {
          // ignore
        }
        this.onStatusChange?.(true);
        return;
      }
      if (msg.type === "ping") {
        try {
          socket.send(JSON.stringify({ type: "pong" }));
        } catch {
          // ignore
        }
        return;
      }
      if (typeof msg.id !== "string") return;
      const entry = this.pending.get(msg.id);
      if (!entry) return;
      this.pending.delete(msg.id);
      clearTimeout(entry.timer);
      if (msg.ok === true) entry.resolve(msg.result);
      else entry.reject(new Error(String(msg.error || "Browser extension command failed")));
    });
    const cleanup = () => {
      clearTimeout(authTimer);
      if (this.socket !== socket) return;
      this.socket = null;
      this.connected = false;
      this.connectedAt = undefined;
      for (const [id, entry] of this.pending) {
        clearTimeout(entry.timer);
        entry.reject(new Error("The browser extension disconnected. Reopen the browser and retry."));
        this.pending.delete(id);
      }
      this.onStatusChange?.(false);
    };
    socket.on("close", cleanup);
    socket.on("error", cleanup);
  }

  isConnected(): boolean {
    return this.connected && this.socket !== null && this.socket.readyState === WebSocket.OPEN;
  }

  sendCommand<T = unknown>(
    command: string,
    params: Record<string, unknown> = {},
    timeoutMs = 20_000,
  ): Promise<T> {
    const socket = this.socket;
    if (!this.isConnected() || !socket) {
      return Promise.reject(
        new Error(
          "The NinIDE Browser Bridge extension is not connected. Open your browser and load the extension (Browser panel -> External browser -> Extension setup), then paste the token in the extension popup.",
        ),
      );
    }
    const id = randomUUID();
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Browser bridge command timed out: ${command}`));
      }, timeoutMs);
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject, timer });
      try {
        socket.send(JSON.stringify({ id, command, params }));
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  async stop(): Promise<void> {
    for (const [id, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(new Error("Browser bridge stopped."));
      this.pending.delete(id);
    }
    if (this.socket) {
      try {
        this.socket.close(1001, "server stopped");
      } catch {
        // ignore
      }
      this.socket = null;
    }
    this.connected = false;
    const wss = this.wss;
    this.wss = null;
    if (!wss) return;
    await new Promise<void>((resolve) => {
      try {
        wss.close(() => resolve());
      } catch {
        resolve();
      }
    });
  }
}
