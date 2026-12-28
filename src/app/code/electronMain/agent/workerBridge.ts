/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { WorkerBridgeOp } from "./workerProtocol";

export interface WorkerCasdoorStatusSnapshot {
  status: string;
  config: { configured: boolean; issuer?: string; clientId?: string; reason?: string };
  identity: { subject?: string; name?: string; displayName?: string; email?: string; organization?: string } | null;
  tenantContext: { activeTenantId?: string; availableTenantIds: string[] };
  [key: string]: unknown;
}

export interface WorkerMainBridge {
  getCasdoorStatusSync(): WorkerCasdoorStatusSnapshot;
  getCasdoorAccessTokenSync(): string | null;
  onCasdoorStatusChange(listener: (kind: string) => void): () => void;
  casdoorResourceCall<T = unknown>(method: string, ...args: unknown[]): Promise<T>;
  casdoorAuthorizeSync?(query: Record<string, unknown>): boolean;
  externalBrowserAction(actionName: string, params: Record<string, unknown>): Promise<Record<string, unknown>>;
  computerUseAction?(op: string, params: Record<string, unknown>): Promise<unknown>;
  openExternal(url: string): Promise<void>;
  relaunchApp(): Promise<void>;
  confirmQuit(activeCount: number): Promise<"wait" | "kill">;
}

export interface MainPlatformHandlers {
  getUserDataDir?: () => string;
  getLogsDir?: () => string;
  openExternal?: (url: string) => Promise<void> | void;
  relaunch?: () => void;
  exit?: (code?: number) => void;
  onBeforeQuit?: (listener: (event?: { preventDefault?: () => void }) => void) => void;
  onceBeforeQuit?: (listener: () => void) => void;
  getMainWindow?: () => unknown;
  getAllWindows?: () => unknown[];
  showMessageBox?: (winOrOptions: unknown, options?: unknown) => Promise<{ response: number }>;
  setAsDefaultProtocolClient?: (protocol: string, execPath?: string, args?: string[]) => boolean | void;
  trashItem?: (absPath: string) => Promise<void>;
  computerUseAction?: (op: string, params: Record<string, unknown>) => Promise<unknown>;
  safeStorage?: {
    isEncryptionAvailable: () => boolean;
    encryptString: (text: string) => Buffer;
    decryptString: (buf: Buffer) => string;
  };
  handleWorkerBridgeInvoke?: (op: WorkerBridgeOp, args: unknown[]) => Promise<unknown>;
}

const DEFAULT_CASDOOR_SNAPSHOT: WorkerCasdoorStatusSnapshot = {
  status: "configuration_needed",
  config: { configured: false },
  identity: null,
  tenantContext: { activeTenantId: undefined, availableTenantIds: [] },
};

let activeWorkerBridge: WorkerMainBridge | null = null;
let mainPlatform: MainPlatformHandlers = {};
let cachedCasdoorSnapshot: WorkerCasdoorStatusSnapshot = DEFAULT_CASDOOR_SNAPSHOT;
let cachedCasdoorAccessToken: string | null = null;
const casdoorListeners = new Set<(kind: string) => void>();

export function isAgentWorkerProcess(): boolean {
  return process.env.APP_AGENT_WORKER === "1" || process.argv.includes("--agent-worker");
}

export function setWorkerMainBridge(bridge: WorkerMainBridge | null): void {
  activeWorkerBridge = bridge;
}

export function getWorkerMainBridge(): WorkerMainBridge | null {
  return activeWorkerBridge;
}

export function installMainPlatformHandlers(handlers: MainPlatformHandlers): void {
  mainPlatform = { ...mainPlatform, ...handlers };
}

export function getMainPlatformHandlers(): MainPlatformHandlers {
  return mainPlatform;
}

export function resolveUserDataDir(): string | null {
  const fromEnv = process.env.APP_USER_DATA_DIR?.trim();
  if (fromEnv) return fromEnv;
  if (mainPlatform.getUserDataDir) {
    try {
      const value = mainPlatform.getUserDataDir();
      if (value) return value;
    } catch {
      // Ignore pre-ready userData failures before Electron app configures userData
    }
  }
  const fromNinsorEnv = process.env.PI_APP_DATA_DIR?.trim();
  return fromNinsorEnv || null;
}

export function resolveLogsDir(): string | null {
  const fromEnv = process.env.APP_LOGS_DIR?.trim();
  if (fromEnv) return fromEnv;
  if (mainPlatform.getLogsDir) {
    try {
      const value = mainPlatform.getLogsDir();
      if (value) return value;
    } catch {
      // Ignore pre-ready logs failures
    }
  }
  return null;
}

export function pushWorkerCasdoorSnapshot(status: unknown, accessToken: string | null): void {
  if (status && typeof status === "object") {
    cachedCasdoorSnapshot = status as WorkerCasdoorStatusSnapshot;
  }
  cachedCasdoorAccessToken = typeof accessToken === "string" && accessToken.length > 0 ? accessToken : null;
  for (const listener of [...casdoorListeners]) {
    try {
      listener("state-change");
    } catch {
      // Isolate listener errors cleanly
    }
  }
}

export function readWorkerCachedCasdoorStatus(): WorkerCasdoorStatusSnapshot {
  return cachedCasdoorSnapshot;
}

export function readWorkerCachedCasdoorToken(): string | null {
  return cachedCasdoorAccessToken;
}

export function subscribeWorkerCasdoorStatus(listener: (kind: string) => void): () => void {
  casdoorListeners.add(listener);
  return () => {
    casdoorListeners.delete(listener);
  };
}

export async function openExternalUrlViaBridge(url: string): Promise<void> {
  if (activeWorkerBridge) {
    await activeWorkerBridge.openExternal(url);
    return;
  }
  if (mainPlatform.openExternal) {
    await mainPlatform.openExternal(url);
    return;
  }
}

export async function relaunchAppViaBridge(): Promise<void> {
  if (activeWorkerBridge) {
    await activeWorkerBridge.relaunchApp();
    return;
  }
  mainPlatform.relaunch?.();
}

export function registerBeforeQuitViaBridge(listener: () => void): void {
  if (activeWorkerBridge || isAgentWorkerProcess()) return;
  if (mainPlatform.onceBeforeQuit) {
    mainPlatform.onceBeforeQuit(listener);
  } else {
    mainPlatform.onBeforeQuit?.(listener);
  }
}

export function getMainWindowViaBridge(): unknown {
  if (activeWorkerBridge || isAgentWorkerProcess()) return null;
  return mainPlatform.getMainWindow?.() ?? null;
}

export function getAllWindowsViaBridge(): unknown[] {
  if (activeWorkerBridge || isAgentWorkerProcess()) return [];
  return mainPlatform.getAllWindows?.() ?? [];
}

export async function trashItemViaBridge(absPath: string): Promise<boolean> {
  if (activeWorkerBridge || isAgentWorkerProcess() || !mainPlatform.trashItem) return false;
  await mainPlatform.trashItem(absPath);
  return true;
}

export function setAsDefaultProtocolClientViaBridge(protocol: string, execPath?: string, args?: string[]): void {
  if (activeWorkerBridge || isAgentWorkerProcess()) return;
  mainPlatform.setAsDefaultProtocolClient?.(protocol, execPath, args);
}

export function getSafeStorageViaBridge(): MainPlatformHandlers["safeStorage"] | null {
  if (activeWorkerBridge || isAgentWorkerProcess()) return null;
  return mainPlatform.safeStorage ?? null;
}

export function createWorkerCasdoorAuthAdapter(bridge: WorkerMainBridge) {
  return {
    status: () => bridge.getCasdoorStatusSync(),
    getAccessToken: () => bridge.getCasdoorAccessTokenSync(),
    onStatusChange: (cb: (kind: string) => void) => bridge.onCasdoorStatusChange(cb),
    authorize: (query: Record<string, unknown>) => bridge.casdoorAuthorizeSync?.(query) ?? true,
  };
}

export function createWorkerCasdoorResourcesAdapter(bridge: WorkerMainBridge) {
  return {
    getCommercialModelCatalog: () => bridge.casdoorResourceCall("getCommercialModelCatalog"),
    assertRuntimePolicy: (action: "prompt" | "model" | "mcp", value?: string) =>
      bridge.casdoorResourceCall("assertRuntimePolicy", action, value),
    assertAiModelCapability: (modelId: string) =>
      bridge.casdoorResourceCall("assertAiModelCapability", modelId),
    reserveCredits: (input: Record<string, unknown>) =>
      bridge.casdoorResourceCall("reserveCredits", input),
    settleCredits: (input: Record<string, unknown>) =>
      bridge.casdoorResourceCall("settleCredits", input),
    releaseCredits: (reservationKey: string) =>
      bridge.casdoorResourceCall("releaseCredits", reservationKey),
    recordRuntimeUsage: (tokens: number, points = 0) =>
      bridge.casdoorResourceCall("recordRuntimeUsage", tokens, points),
  };
}

export async function confirmQuitViaBridge(activeCount: number): Promise<"wait" | "kill"> {
  if (activeWorkerBridge) {
    return activeWorkerBridge.confirmQuit(activeCount);
  }
  if (!mainPlatform.showMessageBox || !mainPlatform.getMainWindow) return "kill";
  const win = mainPlatform.getMainWindow();
  const detail = activeCount === 1
    ? "1 agent task is currently running. Stop it and close the window?"
    : `${activeCount} agent tasks are currently running. Stop them and close the window?`;
  const result = await mainPlatform.showMessageBox(win, {
    type: "question",
    buttons: ["Keep Working", "Stop & Quit"],
    defaultId: 0,
    cancelId: 0,
    title: "Agent tasks in progress",
    message: "Stop running tasks and quit?",
    detail,
  });
  return result.response === 1 ? "kill" : "wait";
}

export async function dispatchExternalBrowserActionViaBridge(
  actionName: string,
  params: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  if (activeWorkerBridge) {
    return activeWorkerBridge.externalBrowserAction(actionName, params);
  }
  const { dispatchExternalBrowserAction } = await import("../browser/external");
  return dispatchExternalBrowserAction(actionName, params);
}

export async function dispatchComputerUseActionViaBridge<T = unknown>(
  op: string,
  params: Record<string, unknown> = {},
): Promise<T> {
  if (activeWorkerBridge?.computerUseAction) {
    return (await activeWorkerBridge.computerUseAction(op, params)) as T;
  }
  if (mainPlatform.computerUseAction) {
    return (await mainPlatform.computerUseAction(op, params)) as T;
  }
  throw new Error(`Computer Use host handler is unavailable in this environment (op=${op})`);
}
