/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { confirmQuitViaBridge, resolveLogsDir, resolveUserDataDir } from "./workerBridge";
import {
  createEmptyWorkerStateMirror,
  type MainToWorkerMessage,
  type WorkerBridgeOp,
  type WorkerStateMirror,
  type WorkerToMainMessage,
} from "./workerProtocol";

export interface UtilityProcessLike {
  readonly pid?: number;
  readonly stdout?: NodeJS.ReadableStream | null;
  readonly stderr?: NodeJS.ReadableStream | null;
  postMessage(message: unknown): void;
  kill(): boolean;
  on(event: string, listener: (...args: any[]) => void): void;
  once(event: string, listener: (...args: any[]) => void): void;
}

export type WorkerForkFn = (
  modulePath: string,
  args?: string[],
  options?: { serviceName?: string; stdio?: string; env?: Record<string, string | undefined> },
) => UtilityProcessLike;

export type WorkerRendererEmitter = (channel: string, payload: unknown) => void;

const WORKER_READY_TIMEOUT_MS = 35_000;
const WORKER_SHUTDOWN_GRACE_MS = 2_000;

export function shouldUseAgentWorkerProcess(): boolean {
  if (process.env.APP_AGENT_DISABLED === "1" || process.env.APP_STANDALONE === "1") return false;
  if (process.env.APP_AGENT_INPROCESS === "1") return false;
  if (process.env.APP_AGENT_WORKER === "1") return false;
  if (process.env.VITEST) return false;
  return Boolean(process.versions.electron);
}

function resolveDefaultWorkerEntryPath(): string {
  const candidates: string[] = [];
  try {
    const dir = dirname(fileURLToPath(import.meta.url));
    candidates.push(resolve(dir, "worker.js"));
    candidates.push(resolve(dir, "../worker.js"));
  } catch {
    // Ignore import.meta resolution failures cleanly
  }
  if (process.argv[1]) {
    candidates.push(resolve(dirname(process.argv[1]), "worker.js"));
  }
  candidates.push(resolve(process.cwd(), "dist/main/worker.js"));
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return resolve(process.cwd(), "dist/main/worker.js");
}

function sanitizeInvokeArgs(args: unknown[]): {
  wireArgs: unknown[];
  signals: Array<{ index: number; signal: AbortSignal }>;
} {
  const signals: Array<{ index: number; signal: AbortSignal }> = [];
  const wireArgs = args.map((item, index) => {
    if (item && typeof item === "object" && !Array.isArray(item)) {
      const rec = item as Record<string, unknown>;
      const maybeSignal = rec.signal;
      if (maybeSignal && typeof maybeSignal === "object" && typeof (maybeSignal as AbortSignal).addEventListener === "function") {
        signals.push({ index, signal: maybeSignal as AbortSignal });
        const clone: Record<string, unknown> = { ...rec, __withSignal: true };
        delete clone.signal;
        return clone;
      }
    }
    return item;
  });
  return { wireArgs, signals };
}

export class AgentWorkerClient {
  private child: UtilityProcessLike | null = null;
  private startPromise: Promise<void> | null = null;
  private disposing = false;
  private mirror: WorkerStateMirror = createEmptyWorkerStateMirror();
  private readonly pending = new Map<
    string,
    { resolve: (value: unknown) => void; reject: (error: Error) => void; cleanup?: () => void }
  >();
  private readonly eventListeners = new Set<(event: unknown) => void>();
  private readonly pluginEventListeners = new Set<(event: unknown) => void>();
  private rendererEmitter: WorkerRendererEmitter | null = null;
  private authUnsubscribe: (() => void) | null = null;
  private configUnsubscribe: (() => void) | null = null;
  private bridgeHandler: ((op: WorkerBridgeOp, args: unknown[]) => Promise<unknown>) | null = null;

  constructor(private readonly forkFn?: WorkerForkFn) {}

  setBridgeHandler(handler: ((op: WorkerBridgeOp, args: unknown[]) => Promise<unknown>) | null): void {
    this.bridgeHandler = handler;
  }

  isRunning(): boolean {
    return this.child !== null;
  }

  getMirror(): WorkerStateMirror {
    return this.mirror;
  }

  setRendererEmitter(emitter: WorkerRendererEmitter | null): () => void {
    this.rendererEmitter = emitter;
    return () => {
      if (this.rendererEmitter === emitter) this.rendererEmitter = null;
    };
  }

  onEvent(listener: (event: unknown) => void): () => void {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  onPluginEvent(listener: (event: unknown) => void): () => void {
    this.pluginEventListeners.add(listener);
    return () => {
      this.pluginEventListeners.delete(listener);
    };
  }

  sendCasdoorSnapshot(status: unknown, accessToken: string | null): void {
    this.post({ kind: "casdoorSync", status, accessToken });
  }

  sendRuntimeConfig(config: unknown): void {
    this.post({ kind: "runtimeConfigSync", config });
  }

  sendEditorContext(context: unknown): void {
    this.post({ kind: "editorContextSync", context });
  }

  private post(message: MainToWorkerMessage): boolean {
    try {
      if (!this.child) return false;
      this.child.postMessage(message);
      return true;
    } catch (err) {
      console.error(
        `[agent-worker] postMessage failed (kind=${message.kind}${message.kind === "invoke" ? `, method=${message.method}` : ""}):`,
        err instanceof Error ? err.message : String(err),
      );
      return false;
    }
  }

  private async resolveForkFn(): Promise<WorkerForkFn> {
    if (this.forkFn) return this.forkFn;
    const electron = await import("electron");
    if (typeof electron.utilityProcess?.fork !== "function") {
      throw new Error("Electron utilityProcess.fork is unavailable in this environment");
    }
    return (modulePath, args, options) =>
      electron.utilityProcess.fork(modulePath, args, options as never) as unknown as UtilityProcessLike;
  }

  async ensureStarted(): Promise<void> {
    if (this.child) return;
    if (this.startPromise) return this.startPromise;
    this.disposing = false;
    this.startPromise = this.spawnWorker().finally(() => {
      this.startPromise = null;
    });
    return this.startPromise;
  }

  private async spawnWorker(): Promise<void> {
    const fork = await this.resolveForkFn();
    const entryPath = resolveDefaultWorkerEntryPath();
    const userDataDir = resolveUserDataDir() ?? undefined;
    const logsDir = resolveLogsDir() ?? (userDataDir ? join(userDataDir, "logs") : undefined);

    const child = fork(entryPath, ["--agent-worker"], {
      serviceName: "agent-worker",
      stdio: "pipe",
      env: {
        ...process.env,
        APP_AGENT_WORKER: "1",
        ...(userDataDir ? { APP_USER_DATA_DIR: userDataDir } : {}),
        ...(logsDir ? { APP_LOGS_DIR: logsDir } : {}),
      },
    });
    this.child = child;

    child.stdout?.on("data", (chunk: Buffer | string) => {
      const text = String(chunk).trim();
      if (text) console.info(`[agent-worker] ${text}`);
    });
    child.stderr?.on("data", (chunk: Buffer | string) => {
      const text = String(chunk).trim();
      if (text) console.warn(`[agent-worker] ${text}`);
    });

    const startedAt = Date.now();
    let spawned = false;
    await new Promise<void>((resolveReady, rejectReady) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        if (this.child === child) this.child = null;
        try {
          child.kill();
        } catch {
          // ignore kill error on startup timeout
        }
        const elapsed = Date.now() - startedAt;
        const timeoutErr = new Error(
          `Agent worker startup timed out after ${elapsed}ms (spawned=${spawned}, pid=${child.pid ?? "none"}, entry=${entryPath})`,
        );
        for (const [id, entry] of this.pending.entries()) {
          this.pending.delete(id);
          entry.cleanup?.();
          entry.reject(timeoutErr);
        }
        rejectReady(timeoutErr);
      }, WORKER_READY_TIMEOUT_MS);

      const handleSpawn = () => {
        spawned = true;
        console.info(`[agent-worker] spawned pid=${child.pid ?? "unknown"} entry=${entryPath}`);
      };

      const handleError = (err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        console.error(`[agent-worker] child error: ${message}`);
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          if (this.child === child) this.child = null;
          rejectReady(new Error(`Agent worker spawn error: ${message}`));
        }
      };

      const handleMessage = (raw: unknown) => {
        const msg = raw as WorkerToMainMessage | undefined;
        if (!msg || typeof msg !== "object" || typeof msg.kind !== "string") return;

        if (msg.kind === "ready") {
          if (msg.state) this.mirror = msg.state;
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            console.info(`[agent-worker] ready in ${Date.now() - startedAt}ms (pid=${child.pid ?? "unknown"})`);
            resolveReady();
          }
          return;
        }

        if (msg.kind === "fatal") {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            rejectReady(new Error(msg.error || "Agent worker fatal initialization failure"));
          }
          return;
        }

        if (msg.kind === "resolve") {
          if (msg.state) this.mirror = msg.state;
          const entry = this.pending.get(msg.id);
          if (!entry) return;
          this.pending.delete(msg.id);
          entry.cleanup?.();
          if (msg.ok) entry.resolve(msg.value);
          else {
            const error = Object.assign(new Error(msg.error ?? "Agent worker RPC failed"), {
              ...(msg.code ? { code: msg.code } : {}),
            });
            entry.reject(error);
          }
          return;
        }

        if (msg.kind === "event") {
          if (msg.channel === "state" && msg.data && typeof msg.data === "object") {
            this.mirror = msg.data as WorkerStateMirror;
            return;
          }
          if (msg.channel === "session") {
            for (const listener of [...this.eventListeners]) {
              try {
                listener(msg.data);
              } catch {
                // Keep event broadcast resilient
              }
            }
            return;
          }
          if (msg.channel === "plugin") {
            for (const listener of [...this.pluginEventListeners]) {
              try {
                listener(msg.data);
              } catch {
                // Keep plugin broadcast resilient
              }
            }
            return;
          }
          if (msg.channel === "renderer" && msg.rendererChannel) {
            this.rendererEmitter?.(msg.rendererChannel, msg.data);
          }
          return;
        }

        if (msg.kind === "bridgeInvoke") {
          void this.handleBridgeInvoke(msg.op, msg.args ?? [])
            .then((value) => {
              this.post({ kind: "bridgeResolve", id: msg.id, ok: true, value });
            })
            .catch((err) => {
              this.post({
                kind: "bridgeResolve",
                id: msg.id,
                ok: false,
                error: err instanceof Error ? err.message : String(err),
              });
            });
        }
      };

      const handleExit = (code: number) => {
        if (this.child === child) this.child = null;
        this.authUnsubscribe?.();
        this.authUnsubscribe = null;
        this.configUnsubscribe?.();
        this.configUnsubscribe = null;
        this.mirror.initialized = false;
        this.mirror.busy = false;
        const exitError = new Error(
          this.disposing ? "Agent worker stopped" : `Agent worker exited unexpectedly (code ${code})`,
        );
        for (const [id, entry] of this.pending.entries()) {
          this.pending.delete(id);
          entry.cleanup?.();
          entry.reject(exitError);
        }
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          rejectReady(exitError);
        }
      };

      child.once("spawn", handleSpawn);
      child.on("error", handleError);
      child.on("message", handleMessage);
      child.once("exit", handleExit);
    });

    await this.bindMainStatePush();
  }

  private async bindMainStatePush(): Promise<void> {
    if (this.authUnsubscribe) return;
    try {
      const { casdoorAuth } = await import("../casdoor/casdoorAuth");
      this.sendCasdoorSnapshot(casdoorAuth.status(), casdoorAuth.getAccessToken());
      this.authUnsubscribe = casdoorAuth.onStatusChange(() => {
        this.sendCasdoorSnapshot(casdoorAuth.status(), casdoorAuth.getAccessToken());
      });
    } catch {
      // Optional in standalone unit tests without Casdoor init
    }
    try {
      const { getAgentRuntimeConfig, onAgentRuntimeConfigChange } = await import(
        "../host/agent/mainAgent/core/agentRuntimeConfig"
      );
      this.sendRuntimeConfig(getAgentRuntimeConfig());
      this.configUnsubscribe = onAgentRuntimeConfigChange((cfg) => {
        this.sendRuntimeConfig(cfg);
      });
    } catch {
      // Optional in standalone unit tests
    }
  }

  private async handleBridgeInvoke(op: WorkerBridgeOp, args: unknown[]): Promise<unknown> {
    if (this.bridgeHandler) {
      return this.bridgeHandler(op, args);
    }
    switch (op) {
      case "casdoorResource": {
        const method = String(args[0] ?? "");
        const callArgs = args.slice(1);
        const { casdoorResources } = await import("../casdoor/casdoorResources");
        const fn = (casdoorResources as unknown as Record<string, unknown>)[method];
        if (typeof fn !== "function") throw new Error(`Unsupported casdoorResources method: ${method}`);
        return (fn as (...a: unknown[]) => unknown)(...callArgs);
      }
      case "browserAction": {
        const { dispatchBrowserToolAction } = await import("../browser/ipc");
        return dispatchBrowserToolAction(String(args[0] ?? ""), (args[1] ?? {}) as Record<string, unknown>);
      }
      case "browserStatus": {
        const { getBrowserService } = await import("../browser/service");
        const service = getBrowserService() as { getBrowserStatusSnapshot?: () => unknown } | null;
        return service?.getBrowserStatusSnapshot?.() ?? { tabs: [], activeTabId: null };
      }
      case "browserBeginRun": {
        const { getBrowserService } = await import("../browser/service");
        const service = getBrowserService();
        if (!service) throw new Error("App BrowserService is not initialized in Main process");
        const lock = await service.beginSubagentRun(String(args[0] ?? ""), typeof args[1] === "string" ? args[1] : undefined);
        return { tabId: lock.tabId, searchEngine: service.getSettings().searchEngine };
      }
      case "browserFinishRun": {
        const { getBrowserService } = await import("../browser/service");
        getBrowserService()?.finishSubagentRun?.(Boolean(args[0]));
        return undefined;
      }
      case "browserValidateUrl": {
        const { validateNavigationUrl } = await import("../browser/security");
        const { getBrowserService } = await import("../browser/service");
        const se = typeof args[1] === "string" ? args[1] : getBrowserService()?.getSettings().searchEngine ?? "duckduckgo";
        return validateNavigationUrl(String(args[0] ?? ""), se as never);
      }
      case "browserCollectTelemetry": {
        const tabId = String(args[0] ?? "");
        const { getBrowserService } = await import("../browser/service");
        const { redactUrl } = await import("../browser/redaction");
        const service = getBrowserService();
        if (!service) {
          return { url: "about:blank", title: "", consoleErrors: [], pageErrors: [], failedRequests: [] };
        }
        const tab = service.getTab(tabId);
        return {
          url: redactUrl(tab?.view.webContents.getURL() || tab?.state.url || "about:blank"),
          title: tab?.state.title || "",
          consoleErrors: service.cdp.getConsole(tabId).filter((c) => c.level === "error").slice(-15).map((c) => ({ text: c.text, source: c.source, line: c.line })),
          pageErrors: service.cdp.getPageErrors(tabId).slice(-15).map((p) => ({ message: p.message, url: p.url, line: p.line })),
          failedRequests: service.cdp.getNetwork(tabId).filter((n) => Boolean(n.failedReason) || (typeof n.status === "number" && n.status >= 400)).slice(-15).map((n) => ({ method: n.method, url: n.url, status: n.status, failedReason: n.failedReason })),
        };
      }
      case "openExternal": {
        const { openExternalUrlViaBridge } = await import("./workerBridge");
        await openExternalUrlViaBridge(String(args[0] ?? ""));
        return undefined;
      }
      case "appRelaunch": {
        const { relaunchAppViaBridge } = await import("./workerBridge");
        await relaunchAppViaBridge();
        return undefined;
      }
      case "quitConfirm": {
        return confirmQuitViaBridge(Number(args[0] ?? 0));
      }
      default:
        throw new Error(`Unsupported bridge op: ${String(op)}`);
    }
  }

  async callWorker<T = unknown>(method: string, ...args: unknown[]): Promise<T> {
    await this.ensureStarted();
    const child = this.child;
    if (!child) throw new Error("Agent worker is not running");
    const id = randomUUID();
    const { wireArgs, signals } = sanitizeInvokeArgs(args);

    return new Promise<T>((resolve, reject) => {
      const cleanupFns: Array<() => void> = [];
      for (const { signal } of signals) {
        if (signal.aborted) {
          this.post({ kind: "invoke", id: randomUUID(), method: "__abortCall", args: [id] });
          continue;
        }
        const onAbort = () => {
          this.post({ kind: "invoke", id: randomUUID(), method: "__abortCall", args: [id] });
        };
        signal.addEventListener("abort", onAbort, { once: true });
        cleanupFns.push(() => signal.removeEventListener("abort", onAbort));
      }
      this.pending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
        cleanup: () => {
          for (const fn of cleanupFns) fn();
        },
      });
      const sent = this.post({ kind: "invoke", id, method, args: wireArgs });
      if (!sent) {
        this.pending.delete(id);
        for (const fn of cleanupFns) fn();
        reject(new Error(`Failed to dispatch worker RPC '${method}'`));
      }
    });
  }

  async dispose(): Promise<void> {
    this.disposing = true;
    this.authUnsubscribe?.();
    this.authUnsubscribe = null;
    this.configUnsubscribe?.();
    this.configUnsubscribe = null;
    const child = this.child;
    if (!child) {
      this.mirror = createEmptyWorkerStateMirror();
      return;
    }
    this.post({ kind: "shutdown" });
    await new Promise<void>((resolveWait) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        resolveWait();
      };
      child.once("exit", finish);
      setTimeout(() => {
        if (!done) {
          try {
            child.kill();
          } catch {
            // ignore kill error
          }
          finish();
        }
      }, WORKER_SHUTDOWN_GRACE_MS);
    });
    this.child = null;
    this.mirror = createEmptyWorkerStateMirror();
  }
}

let sharedWorkerClient: AgentWorkerClient | null = null;

export function getAgentWorkerClient(): AgentWorkerClient {
  if (!sharedWorkerClient) sharedWorkerClient = new AgentWorkerClient();
  return sharedWorkerClient;
}
