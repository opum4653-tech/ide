/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { invoke, listen, type UnlistenFn } from "@app/platform/electron-api";
import type { AgentDefaults } from "@app/shared-types";

export interface ManagedWorktreeEntry {
  path: string;
  branch: string;
  head: string;
  sizeBytes: number;
  mtimeMs: number;
  dirty: boolean;
  isMain: boolean;
  isAppManaged: boolean;
}

export interface ManagedWorktreesSummary {
  cwd: string;
  entries: ManagedWorktreeEntry[];
  totalSizeBytes: number;
  managedCount: number;
}

export interface RequiredDomainEntry {
  domain: string;
  label: string;
  url: string;
}

export interface NetworkDiagnosticCheck {
  id: string;
  label: string;
  target: string;
  ok: boolean;
  dnsResolved: boolean;
  resolvedAddress?: string;
  latencyMs: number;
  httpStatus?: number;
  error?: string;
}

export interface NetworkDiagnosticsReport {
  checkedAt: string;
  httpMode: string;
  proxyUrl: string;
  proxyStatus?: NetworkDiagnosticCheck;
  checks: NetworkDiagnosticCheck[];
}

export interface GitOriginInfo {
  hasRemote: boolean;
  remoteUrl: string | null;
  webUrl: string | null;
}

export async function worktreesList(cwd?: string): Promise<ManagedWorktreesSummary> {
  return invoke<ManagedWorktreesSummary>("worktrees:list", cwd ? { cwd } : {});
}

export async function worktreesPrune(
  cwd?: string,
  overrides?: { maxWorktrees?: number; maxWorktreeSizeGb?: number },
): Promise<{ prunedPaths: string[]; skippedDirtyCount: number; summary: ManagedWorktreesSummary }> {
  return invoke("worktrees:prune", {
    ...(cwd ? { cwd } : {}),
    ...(overrides ?? {}),
  });
}

export async function worktreesRemove(
  path: string,
  options?: { cwd?: string; force?: boolean },
): Promise<{ removed: boolean; error?: string }> {
  return invoke("worktrees:remove", {
    path,
    ...(options?.cwd ? { cwd: options.cwd } : {}),
    force: options?.force ?? false,
  });
}

export async function netRequiredDomains(): Promise<RequiredDomainEntry[]> {
  return invoke<RequiredDomainEntry[]>("net:required-domains");
}

export async function netRunDiagnostics(): Promise<NetworkDiagnosticsReport> {
  return invoke<NetworkDiagnosticsReport>("net:run-diagnostics");
}

export async function gitOriginInfo(cwd?: string): Promise<GitOriginInfo> {
  return invoke<GitOriginInfo>("git:origin-info", cwd ? { cwd } : {});
}

export async function workspaceIgnoreRead(): Promise<{ path: string; content: string }> {
  return invoke("workspace:ignore-read");
}

export async function workspaceIgnoreWrite(content: string): Promise<{ path: string; saved: boolean }> {
  return invoke("workspace:ignore-write", { content });
}

export async function workspaceIgnoreFiles(limit = 300): Promise<{ cwd: string; included: string[]; excluded: string[] }> {
  return invoke("workspace:ignore-files", { limit });
}

export async function workspaceIgnoreTest(path: string): Promise<{ path: string; ignored: boolean; reason: string }> {
  return invoke("workspace:ignore-test", { path });
}

export async function settingsExportBundle(): Promise<Record<string, unknown>> {
  return invoke("settings:export-bundle");
}

export async function settingsImportBundle(bundle: Record<string, unknown>): Promise<{ imported: boolean }> {
  return invoke("settings:import-bundle", bundle);
}

export function onDefaultsChanged(listener: (defaults: AgentDefaults) => void): Promise<UnlistenFn> {
  return listen<AgentDefaults>("app://defaults-changed", (ev) => {
    if (ev?.payload) listener(ev.payload);
  });
}

export function onProvidersChanged(listener: (payload?: { reason?: string }) => void): Promise<UnlistenFn> {
  return listen<{ reason?: string }>("app://providers-changed", (ev) => {
    listener(ev?.payload);
  });
}
