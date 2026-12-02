/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const MAX_RESTARTS = 3;
 
const RESTART_WINDOW_MS = 60_000;
 
const DISPOSE_GRACE_MS = 5_000;

export type SupervisorMode = "fresh" | "running" | "degraded" | "disposed";

export interface SupervisorEvents {
  "host/restarting": { attempt: number; reason: string };
  "host/degraded": { restarts: number; lastReason: string };
  "host/recovered": { restarts: number };
  "renderer/crashed": { windowLabel: string; exitCode: number; reason: string };
}

export interface SupervisorLogger {
  info: (target: string, message: string, fields?: Record<string, unknown>) => void;
  warn: (target: string, message: string, fields?: Record<string, unknown>) => void;
  error: (target: string, message: string, fields?: Record<string, unknown>) => void;
}

export interface HostSpawner {
   
  spawn(): { on(event: "exit", cb: (code: number | null, signal: NodeJS.Signals | null) => void): unknown; kill(): void };
   
  shutdown?(): Promise<void>;
}

export interface RendererObserver {
   
  attach(label: string, recreate: () => void): () => void;
}

export interface NodeAgentObserver {
  on(event: "agent:crash", cb: (detail: { sessionId?: string; exitCode: number | null; signal: NodeJS.Signals | null }) => void): unknown;
}

export interface HostSupervisorOptions {
  logger: SupervisorLogger;
  host: HostSpawner;
  renderer: RendererObserver;
  nodeAgent?: NodeAgentObserver;
  crashpadDir?: string;
  now?: () => number;
}

export class HostSupervisor extends EventEmitter {
  private mode: SupervisorMode = "fresh";
  private restartTimestamps: number[] = [];
  private lastCrashReason = "unknown";
  private disposed = false;
  private detachRenderer?: () => void;
  private detachAgent?: () => unknown;
  private hostExitHandler?: (code: number | null, signal: NodeJS.Signals | null) => void;
  private child: ReturnType<HostSpawner["spawn"]> | null = null;
  private shutdownTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly logger: SupervisorLogger;
  private readonly host: HostSpawner;
  private readonly renderer: RendererObserver;
  private readonly nodeAgent: NodeAgentObserver | undefined;
  private readonly crashpadDir: string | undefined;
  private readonly now: () => number;

  constructor(opts: HostSupervisorOptions) {
    super();
    this.logger = opts.logger;
    this.host = opts.host;
    this.renderer = opts.renderer;
    this.nodeAgent = opts.nodeAgent;
    this.crashpadDir = opts.crashpadDir;

    this.now = opts.now ?? Date.now;
     
  }

  start(): void {
    if (this.disposed) return;
    this.mode = "running";
    this.spawnHost();
    this.detachRenderer = this.renderer.attach("main", () => this.recreatePrimary());
    if (this.nodeAgent) {

      const unsub = this.nodeAgent.on("agent:crash", (detail) => {
        this.logger.warn("ninide.host.supervisor", "node agent sidecar crashed", {
          sessionId: detail.sessionId,
          exitCode: detail.exitCode,
          signal: detail.signal,
        });
      });
      this.detachAgent = typeof unsub === "function" ? (unsub as () => unknown) : undefined;
    }
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    this.mode = "disposed";
    this.detachRenderer?.();
    if (typeof this.detachAgent === "function") {
      try {
         
        (this.detachAgent as any)();
      } catch {
         
      }
    }
    if (this.shutdownTimer) {
      clearTimeout(this.shutdownTimer);
      this.shutdownTimer = null;
    }
    if (this.host.shutdown) {
      try {
        await this.host.shutdown();
      } catch (err) {
        this.logger.warn("ninide.host.supervisor", "graceful shutdown failed", { error: String(err) });
      }
    } else if (this.child) {
      this.child.kill();
    }
  }

  getMode(): SupervisorMode {
    return this.mode;
  }

  async forceRestart(reason: string): Promise<void> {
    if (this.disposed) return;
    this.lastCrashReason = reason;
    this.logger.info("ninide.host.supervisor", "force restart requested", { reason });
    this.scheduleRestart(reason);
  }

  private spawnHost(): void {
    const child = this.host.spawn();
    this.child = child;
    this.hostExitHandler = (code, signal) => {
      this.handleHostExit(code, signal);
    };
    child.on("exit", this.hostExitHandler);
  }

  private handleHostExit(code: number | null, signal: NodeJS.Signals | null): void {
    if (this.disposed) return;
     
    if (this.mode === "disposed") return;
    const reason = `exit code=${code} signal=${signal ?? "none"}`;
    this.lastCrashReason = reason;
    this.logger.warn("ninide.host.supervisor", "host-core exited", { code, signal });
    this.writeCrashpadDump("host", reason, code, signal);
    if (code === 0 || signal === "SIGTERM" || signal === "SIGINT") {
       
      this.mode = "disposed";
      this.child = null;
      return;
    }
    this.scheduleRestart(reason);
  }

  private scheduleRestart(reason: string): void {
    const now = this.now();
    this.restartTimestamps = this.restartTimestamps.filter(
      (ts) => now - ts < RESTART_WINDOW_MS,
    );
    if (this.restartTimestamps.length >= MAX_RESTARTS) {
      this.mode = "degraded";
      this.logger.error("ninide.host.supervisor", "host-core marked degraded", {
        restarts: this.restartTimestamps.length,
        reason,
      });
      this.emit("host/degraded", { restarts: this.restartTimestamps.length, lastReason: reason });
      return;
    }
    this.restartTimestamps.push(now);
    const attempt = this.restartTimestamps.length;
    this.logger.info("ninide.host.supervisor", "host-core restart scheduled", { attempt, reason });
    this.emit("host/restarting", { attempt, reason });

    this.child = null;

    this.spawnHost();
    this.emit("host/recovered", { restarts: attempt });
  }

  private recreatePrimary(): void {
     
    this.logger.warn("ninide.host.supervisor", "primary renderer crashed; window recreation triggered by observer");
    this.emit("renderer/crashed", {
      windowLabel: "main",
      exitCode: -1,
      reason: "render-process-gone",
    });
  }

  private writeCrashpadDump(kind: string, reason: string, code: number | null, signal: NodeJS.Signals | null): void {
    if (!this.crashpadDir) return;
    try {
      if (!existsSync(this.crashpadDir)) mkdirSync(this.crashpadDir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const path = join(this.crashpadDir, `${kind}-${stamp}.json`);
      writeFileSync(path, JSON.stringify({
        schema: "ninide.crashpad.v1",
        kind,
        reason,
        code,
        signal,
        capturedAt: new Date().toISOString(),
      }, null, 2));
      this.logger.info("ninide.host.supervisor", "crashpad dump written", { path });
    } catch (err) {
      this.logger.warn("ninide.host.supervisor", "crashpad dump failed", { error: String(err) });
    }
  }
}

export const HostSupervisorLimits = {
  MAX_RESTARTS,
  RESTART_WINDOW_MS,
  DISPOSE_GRACE_MS,
} as const;
