/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { PendingRpcChannel } from "@ninide/plugin-host/rpc-contract";
import { createRendererLogger, type RendererLogger } from "@ninide/logging-renderer";
import { recordRendererDiagnostic } from "./diagnosticsRecorder";

export * from "./diagnosticsRecorder";

export type UnlistenFn = () => void;

export interface ElectronEvent<T = unknown> {
  type: string;
  payload: T;
}

export interface ElectronWindowApi {
  apiVersion: 1;
  invoke: (channel: string, args?: unknown) => Promise<unknown>;
  rpc: {
    request: (message: unknown) => Promise<unknown>;
    onMessage: (handler: (message: unknown) => void) => UnlistenFn;
  };
  harness?: {
    address: () => Promise<{ host: string; port: number; baseUrl: string; token?: string } | undefined>;
    loadSessionCursors: () => Promise<Record<string, number>>;
    saveSessionCursors: (cursor: Record<string, number>) => Promise<unknown>;
  };
  clipboard: {
    readText: () => Promise<string>;
    writeText: (text: string) => Promise<void>;
  };
  events: {
    openPiStream: (handler: (payload: unknown) => void) => Promise<UnlistenFn | null>;
    on: (channel: string, handler: (payload: unknown) => void) => UnlistenFn;
  };
  dialog: {
    open: (options?: unknown) => Promise<string | string[] | null>;
    save: (options?: unknown) => Promise<string | null>;
    ask: (options: { message: string; title?: string; okLabel?: string; cancelLabel?: string }) => Promise<boolean>;
    confirm: (options: { message: string }) => Promise<boolean>;
    message: (options: { message: string }) => Promise<void>;
  };
  window: {
    label: () => string;
    minimize: () => Promise<void>;
    toggleMaximize: () => Promise<void>;
    close: () => Promise<void>;
    isMaximized: () => Promise<boolean>;
    setTitleBarOverlay: (options: { color: string; symbolColor: string }) => Promise<boolean>;
    onResized: (handler: () => void | Promise<void>) => Promise<UnlistenFn>;
  };
  webview: {
    label: () => string;
    onDragDropEvent: (handler: (event: { payload: unknown }) => void) => Promise<UnlistenFn>;
  };
  debug: {
    enabled: boolean;
    toggleDevTools: () => Promise<void>;
    reload: () => Promise<void>;
    forceReload: () => Promise<void>;
    info: () => Promise<{ url: string; readyState: string; userAgent: string }>;
  };
}

export interface HostCoreStatus {
  mode: "ok" | "degraded" | "unavailable";
  crashes: number;
  lastReason?: string;
}

export function getElectronBridgeStatus(): {
  available: boolean;
  reason?: string;
  apiVersion?: number;
  hostCore?: HostCoreStatus;
} {
  const api = (window as Window & { api?: { apiVersion?: unknown; getElectronBridgeStatus?: () => { hostCore?: unknown } } }).api;
  if (!api) return { available: false, reason: "preload-not-loaded" };
  if (api.apiVersion !== 1) return { available: false, reason: "unsupported-version", apiVersion: typeof api.apiVersion === "number" ? api.apiVersion : undefined };
  const hostCore = api.getElectronBridgeStatus?.().hostCore;
  return {
    available: true,
    apiVersion: 1,
    ...(isHostCoreStatus(hostCore) ? { hostCore } : {}),
  };
}

function isHostCoreStatus(value: unknown): value is HostCoreStatus {
  if (!value || typeof value !== "object") return false;
  const mode = (value as { mode?: unknown }).mode;
  return mode === "ok" || mode === "degraded" || mode === "unavailable";
}

export class ElectronBridgeUnavailableError extends Error {
  readonly name = "ElectronBridgeUnavailable";
  readonly reason: string;
  readonly apiVersion?: number;
  constructor(reason: string, apiVersion?: number) {
    super(`Electron bridge is unavailable: ${reason}`);
    this.reason = reason;
    if (apiVersion !== undefined) this.apiVersion = apiVersion;
  }
}

export function isElectronBridgeUnavailable(err: unknown): boolean {
  if (err instanceof ElectronBridgeUnavailableError) return true;
  if (err && typeof err === "object" && (err as { name?: unknown }).name === "ElectronBridgeUnavailable") return true;
  return false;
}

export async function listenSafe<T = unknown>(
  channel: string,
  handler: (event: ElectronEvent<T>) => void,
  onUnavailable?: (err: ElectronBridgeUnavailableError) => void,
): Promise<UnlistenFn | null> {
  try {
    return await listen<T>(channel, handler);
  } catch (err) {
    if (isElectronBridgeUnavailable(err)) {
      onUnavailable?.(err as ElectronBridgeUnavailableError);
      return null;
    }
    throw err;
  }
}

const channelAliases: Record<string, string> = {
  open_url: "shell:open-external",
  open_path: "shellfs:open-path",
  reveal_in_folder: "shellfs:reveal",
  browse_directory: "shellfs:browse-directory",
  list_dir: "shellfs:list-dir",
  path_stat: "shellfs:stat",
  read_text_file: "shellfs:read-text",
  write_text_file: "shellfs:write-text",
  export_text_file: "shellfs:export-text",
};

export function normalizeElectronChannel(channel: string): string {
  return channelAliases[channel] ?? channel;
}

let _bridgeLogger: RendererLogger | null = null;
let _loggedPreloadMissing = false;
let _loggedUnsupportedVersion = false;

export function getBridgeLogger(): RendererLogger {
  if (!_bridgeLogger) {
    const devMode = ((typeof import.meta !== "undefined" && (import.meta as ImportMeta & { env?: { DEV?: boolean } }).env?.DEV) || false);
    _bridgeLogger = createRendererLogger({ devMode, name: "bridge" });
  }
  return _bridgeLogger;
}

function getApi(): ElectronWindowApi {
  const api = (window as Window & { api?: unknown }).api;
  if (!api) {
    if (!_loggedPreloadMissing) {
      _loggedPreloadMissing = true;
      getBridgeLogger().warn("bridge unavailable", { msg: "bridge.unavailable", reason: "preload-not-loaded" });
    }
    throw new ElectronBridgeUnavailableError("preload-not-loaded");
  }
  if (typeof api !== "object" || api === null || (api as { apiVersion?: unknown }).apiVersion !== 1) {
    if (!_loggedUnsupportedVersion) {
      _loggedUnsupportedVersion = true;
      getBridgeLogger().warn("bridge unavailable", { msg: "bridge.unavailable", reason: "unsupported-version" });
    }
    const apiVer = (api as { apiVersion?: unknown }).apiVersion;
    throw new ElectronBridgeUnavailableError("unsupported-version", typeof apiVer === "number" ? apiVer : undefined);
  }
  return api as unknown as ElectronWindowApi;
}

export async function invoke<T = unknown>(channel: string, args?: unknown): Promise<T> {
  const normalized = normalizeElectronChannel(channel);
  const startedAt = typeof performance !== "undefined" ? performance.now() : Date.now();
  try {
    const res = (await getApi().invoke(normalized, args)) as T;
    const elapsed = (typeof performance !== "undefined" ? performance.now() : Date.now()) - startedAt;
    if (elapsed >= 4_000 && !normalized.startsWith("diagnostics:")) {
      recordRendererDiagnostic({
        level: "warn",
        category: "ipc",
        message: `Slow IPC invoke '${normalized}' completed in ${Math.round(elapsed)}ms`,
        durationMs: Math.round(elapsed),
      });
    }
    return res;
  } catch (e) {

    if (e instanceof Error && e.name === "ElectronBridgeUnavailable") {
      getBridgeLogger().warn("bridge invoke failed", { msg: "bridge.invoke.failed", channel, error: e.message });
    }
    const raw = e instanceof Error ? e.message : String(e);
    const stripped = raw.replace(/^Error invoking remote method '[^']+':\s*/i, "");
    if (!normalized.startsWith("diagnostics:")) {
      recordRendererDiagnostic({
        level: "error",
        category: "ipc",
        message: `IPC '${normalized}' failed: ${stripped || raw}`,
        stack: e instanceof Error ? e.stack : undefined,
      });
    }
    if (e instanceof Error) {

      const out = new Error(stripped || raw) as Error & Record<string, unknown>;
      out.name = e.name;
      out.stack = e.stack;
      for (const key of Object.getOwnPropertyNames(e)) {
        if (key === "message" || key === "name" || key === "stack") continue;
        try {
          out[key] = (e as unknown as Record<string, unknown>)[key];
        } catch {
           
        }
      }
      throw out;
    }
    throw new Error(stripped || raw);
  }
}

const DEFAULT_IPC_TIMEOUT_MS = 30_000;
const MAX_IPC_TIMEOUT_MS = 300_000;

export class IpcTimeoutError extends Error {
  constructor(public readonly channel: string, public readonly timeoutMs: number) {
    super(`IPC call timed out (${timeoutMs}ms): ${channel}`);
    this.name = "IpcTimeoutError";
  }
}

export async function invokeWithTimeout<T = unknown>(
  channel: string,
  args?: unknown,
  timeoutMs: number = DEFAULT_IPC_TIMEOUT_MS,
): Promise<T> {
  const capped = Math.min(Math.max(timeoutMs, 1000), MAX_IPC_TIMEOUT_MS);
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new IpcTimeoutError(channel, capped)), capped);
  });
  try {
    return await Promise.race([invoke<T>(channel, args), timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function rpcRequest<T = unknown>(message: unknown): Promise<T> {
  return (await getApi().rpc.request(message)) as T;
}

let rendererRpcChannel: PendingRpcChannel | undefined;
let rendererRpcBridgeUnlisten: UnlistenFn | undefined;
const rendererRpcInteractionWaiters = new Map<string, { resolve: (value: unknown) => void; timer: ReturnType<typeof setTimeout> }>();

function getRendererRpcChannel(): PendingRpcChannel {
	if (rendererRpcChannel) return rendererRpcChannel;
	rendererRpcChannel = new PendingRpcChannel(async (message) => { await getApi().rpc.request(message); });
	registerDefaultRendererRpcHandlers(rendererRpcChannel);
  rendererRpcBridgeUnlisten = getApi().rpc.onMessage((message) => {
    void rendererRpcChannel?.receive(message);
  });
  return rendererRpcChannel;
}

export function ensureRendererRpcChannel(): void {
	getRendererRpcChannel();
}

function registerDefaultRendererRpcHandlers(channel: PendingRpcChannel): void {
	channel.on("session.event", () => ({ accepted: true as const }));
	channel.on("plugin.event", () => ({ accepted: true as const }));
	channel.on("session.permission", (payload) => waitForRendererRpcInteraction(payload));
	channel.on("session.question", (payload) => waitForRendererRpcInteraction(payload));
}

function waitForRendererRpcInteraction(payload: unknown): Promise<unknown> {
	const requestId = payload && typeof payload === "object" && typeof (payload as { requestId?: unknown }).requestId === "string"
		? (payload as { requestId: string }).requestId : undefined;
	if (!requestId) return Promise.resolve({ cancelled: true });
	return new Promise((resolve) => {
		const timer = setTimeout(() => {
			rendererRpcInteractionWaiters.delete(requestId);
			resolve({ cancelled: true });
		}, 30_000);
		timer.unref?.();
		rendererRpcInteractionWaiters.set(requestId, { resolve, timer });
	});
}

export function resolveRendererRpcInteraction(requestId: string, value: unknown): boolean {
	const waiter = rendererRpcInteractionWaiters.get(requestId);
	if (!waiter) return false;
	rendererRpcInteractionWaiters.delete(requestId);
	clearTimeout(waiter.timer);
	waiter.resolve(value);
	return true;
}

export function registerRendererRpcHandler(method: string, handler: (payload: unknown) => unknown | Promise<unknown>): UnlistenFn {
	return getRendererRpcChannel().on(method, handler);
}

export function rendererRpcChannelRequest(method: string, payload: unknown, signal?: AbortSignal) {
  return getRendererRpcChannel().request(method, payload, signal);
}

export function listenRpc(handler: (message: unknown) => void): UnlistenFn {
  const unlisten = getApi().rpc.onMessage(handler);
  getRendererRpcChannel();
  return () => {
    unlisten();
    void rendererRpcBridgeUnlisten;
  };
}

export async function listen<T = unknown>(
  channel: string,
  handler: (event: ElectronEvent<T>) => void,
): Promise<UnlistenFn> {
  return getApi().events.on(channel, (payload) => handler({ type: channel, payload: payload as T }));
}

export async function openPiStream(handler: (payload: unknown) => void): Promise<UnlistenFn | null> {
  const api = getApi();
  if (!api.events || typeof api.events.openPiStream !== "function") return null;
  return api.events.openPiStream(handler);
}

export async function openPaths(options: Record<string, unknown> = {}): Promise<string[]> {
  const result = await getApi().dialog.open(options);
  if (!result) return [];
  return Array.isArray(result) ? result.filter((p) => typeof p === "string" && p.length > 0) : [result];
}

export async function openOne(options: Record<string, unknown> = {}): Promise<string | null> {
  const paths = await openPaths(options);
  return paths[0] ?? null;
}

/**
 * @deprecated Ambiguous legacy entrypoint (typed as `string | string[] | null`, always returns an array).
 * Prefer `openPaths()` (multi-select) or `openOne()` (single-select).
 */
export async function open(options: Record<string, unknown> = {}): Promise<string | string[] | null> {
  return getApi().dialog.open(options);
}

export async function save(options: Record<string, unknown> = {}): Promise<string | null> {
  return getApi().dialog.save(options);
}

export async function confirm(message: string, options?: { tone?: "info" | "warning" | "danger" | "neutral"; description?: string; confirmLabel?: string; cancelLabel?: string }): Promise<boolean> {
  const { useGlobalConfirmStore } = await import("@ninide/ui-state/global-confirm-store");
  return useGlobalConfirmStore.getState().show({
    title: message,
    ...(options?.tone === undefined ? {} : { tone: options.tone }),
    ...(options?.description === undefined ? {} : { description: options.description }),
    ...(options?.confirmLabel === undefined ? {} : { confirmLabel: options.confirmLabel }),
    ...(options?.cancelLabel === undefined ? {} : { cancelLabel: options.cancelLabel }),
  });
}

export async function ask(message: string, options?: { tone?: "info" | "warning" | "danger" | "neutral"; description?: string; confirmLabel?: string; cancelLabel?: string }): Promise<boolean> {
  return confirm(message, options);
}

export function getCurrentWindow(): ElectronWindowApi["window"] {
  return getApi().window;
}

export function getCurrentWebview(): ElectronWindowApi["webview"] {
  return getApi().webview;
}

export function convertFileSrc(filePath: string): string {
  return filePath;
}

export const rustHost = {
  agent: {
    prompt: (params: { sessionId: string; workspaceRoot: string; prompt: string; apiKey?: string }) =>
      invoke("rust-agent:prompt", params),
    abort: (sessionId: string) => invoke("rust-agent:abort", { sessionId }),
    approve: (sessionId: string, requestId: string, decision: string) =>
      invoke("rust-agent:approve", { sessionId, requestId, decision }),
    rewind: (sessionId: string, snapshotId: string) =>
      invoke("rust-agent:rewind", { sessionId, snapshotId }),
    inline: (params: { sessionId: string; workspaceRoot: string; filePath: string; prefix: string; suffix: string; apiKey?: string }) =>
      invoke("rust-agent:inline", params),
  },
  secrets: {
    set: (ref: string, value: string, label?: string) =>
      invoke("rust-secrets:set", { ref, value, label }),
    get: (ref: string) => invoke("rust-secrets:get", { ref }),
    delete: (ref: string) => invoke("rust-secrets:delete", { ref }),
    list: () => invoke("rust-secrets:list"),
  },
  session: {
    search: (query: string, limit?: number) =>
      invoke("rust-session:search", { query, limit }),
    getMessage: (sessionId: string, lineNo: number) =>
      invoke("rust-session:message", { sessionId, lineNo }),
    setRoot: (sessionRoot: string) =>
      invoke("rust-session:set-root", { sessionRoot }),
  },
  workspace: {
    resolve: (path: string) => invoke("rust-workspace:resolve", { path }),
    check: (path: string) => invoke("rust-workspace:check", { path }),
    listIgnored: () => invoke("rust-workspace:list-ignored"),
    setRoot: (workspaceRoot: string) =>
      invoke("rust-workspace:set-root", { workspaceRoot }),
  },
  model: {
    route: (params: unknown) => invoke("rust-model:route", params),
  },
  permissions: {
    evaluate: (params: unknown) => invoke("rust-permissions:evaluate", params),
    readRules: () => invoke("rust-permissions:read-rules"),
    writeRules: (rules: unknown[]) => invoke("rust-permissions:write-rules", { rules }),
    readMode: () => invoke("rust-permissions:read-mode"),
    writeMode: (mode: string) => invoke("rust-permissions:write-mode", { mode }),
  },
  audit: {
    append: (params: { kind: string; outcome: string; action: string; [key: string]: unknown }) =>
      invoke("rust-audit:append", params),
    tail: (limit = 50) => invoke("rust-audit:tail", { limit }),
  },
};
