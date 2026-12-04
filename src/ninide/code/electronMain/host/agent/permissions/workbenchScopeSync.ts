/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type AgentHostState } from "../mainAgent/core/stateShape";

let state: AgentHostState | null = null;

type NinIDEEmitFn = (channel: string, payload: unknown) => void;
type CasdoorStatusFn = () => any;

const GLOBAL_KEYS = {
  emit: "__ninideRendererEmit__",
  state: "__ninideWorkbenchScopeState__",
  casdoorStatus: "__ninideWorkbenchScopeCasdoorStatus__",
} as const;

function getGlobalEmit(): NinIDEEmitFn | null {
  const g = globalThis as unknown as Record<string, NinIDEEmitFn | undefined>;
  return g[GLOBAL_KEYS.emit] ?? null;
}
function getGlobalState(): AgentHostState | null {
  const g = globalThis as unknown as Record<string, AgentHostState | undefined>;
  return g[GLOBAL_KEYS.state] ?? null;
}
function getGlobalCasdoorStatus(): CasdoorStatusFn | null {
  const g = globalThis as unknown as Record<string, CasdoorStatusFn | undefined>;
  return g[GLOBAL_KEYS.casdoorStatus] ?? null;
}
function emitRendererEventImpl(channel: string, payload: unknown): void {
  const emit = getGlobalEmit();
  if (emit) emit(channel, payload);
}

export function __registerDefaultRendererEventEmitter(emit: NinIDEEmitFn): void {
  const g = globalThis as unknown as Record<string, NinIDEEmitFn>;
  g[GLOBAL_KEYS.emit] = emit;
}
export function __registerDefaultState(s: AgentHostState): void {
  const g = globalThis as unknown as Record<string, AgentHostState>;
  g[GLOBAL_KEYS.state] = s;
}
export function __registerDefaultCasdoorStatus(fn: CasdoorStatusFn): void {
  const g = globalThis as unknown as Record<string, CasdoorStatusFn>;
  g[GLOBAL_KEYS.casdoorStatus] = fn;
}

export interface InstallWorkbenchScopeSyncDeps {
  state: AgentHostState;
  emitRendererEvent: (channel: string, payload: unknown) => void;
  casdoorStatus: () => any;
}

export function installWorkbenchScopeSync(deps: InstallWorkbenchScopeSyncDeps): void {
  if (deps.state) state = deps.state;
  __registerDefaultState(deps.state);
  __registerDefaultRendererEventEmitter(deps.emitRendererEvent);
  __registerDefaultCasdoorStatus(deps.casdoorStatus);
}

export function __resetWorkbenchScopeSyncForTest(): void {
  state = null;
  const g = globalThis as unknown as Record<string, unknown>;
  delete g[GLOBAL_KEYS.emit];
  delete g[GLOBAL_KEYS.state];
  delete g[GLOBAL_KEYS.casdoorStatus];
}

export async function syncWorkbenchScope(force = false): Promise<void> {
   
  const resolvedState = state ?? getGlobalState();
  if (!resolvedState) {
    throw new Error(
      "[ninide] syncWorkbenchScope called but workbench-scope-sync is not installed. " +
        "Call installWorkbenchScopeSync() (via installMicrokernelHost) or " +
        "register the default deps from agent-host.ts module-load.",
    );
  }

  const resolvedCasdoorStatus = getGlobalCasdoorStatus();
  if (!resolvedCasdoorStatus) {
    throw new Error(
      "[ninide] syncWorkbenchScope: no casdoorStatus registered. " +
        "Call installWorkbenchScopeSync() or __registerDefaultCasdoorStatus().",
    );
  }

  try {
    const status = resolvedCasdoorStatus();
    const desiredScope = `${status.config.configured ? "configured" : "local"}:${status.tenantContext.activeTenantId ?? "none"}:${status.identity?.subject ?? "anonymous"}`;
    if (!force && resolvedState.scopeKey === desiredScope) return;
    resolvedState.scopeKey = desiredScope;
    process.env.NINIDE_WORKBENCH_SCOPE = desiredScope;
    emitRendererEventImpl("ninide://workbench-scope", {
      scope: desiredScope,
      at: new Date().toISOString(),
    });
  } catch (error) {
    console.error("[ninide] syncWorkbenchScope failed", error);
  }
}
