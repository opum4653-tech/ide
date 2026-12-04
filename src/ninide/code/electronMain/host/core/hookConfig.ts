/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import {
  parseHookConfig,
  type HookConfig,
  type HookDiagnostic,
  type HookDialect,
} from "@ninide/plugin-host";

export interface HookRuntimeConfig {
  packageName: string;
  packageRoot: string;
  dialect: HookDialect;
  configPath?: string;
  defaultTimeoutMs: number;
  stderrSummaryMaxChars: number;
  model?: string;
  config: HookConfig;
  diagnostics: HookDiagnostic[];
}

export interface HookRuntimeRegistration {
  packageName: string;
  packageRoot: string;
  dialect: HookDialect;
  configPath?: string;
  config?: unknown;
  defaultTimeoutMs?: number;
  stderrSummaryMaxChars?: number;
  model?: string;
}

const registeredHookConfigs = new Map<symbol, HookRuntimeRegistration>();

export function registerHookConfig(registration: HookRuntimeRegistration): () => void {
  const token = Symbol(registration.packageName);
  registeredHookConfigs.set(token, { ...registration, packageRoot: resolve(registration.packageRoot) });
  return () => { registeredHookConfigs.delete(token); };
}

export function listRegisteredHookConfigs(): HookRuntimeRegistration[] {
  return [...registeredHookConfigs.values()].map((registration) => ({ ...registration }));
}

export function hookRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function asPositiveInteger(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.min(Math.floor(value), 10 * 60 * 1000) : fallback;
}

function resolveConfigPath(root: string, value: string): string {
  const resolvedRoot = resolve(root);
  const candidate = isAbsolute(value) ? resolve(value) : resolve(resolvedRoot, value);
  const pathRelative = relative(resolvedRoot, candidate);
  if (pathRelative === ".." || pathRelative.startsWith(`..${sep}`) || isAbsolute(pathRelative)) {
    throw new Error(`hook config path escapes package root: ${value}`);
  }
  return candidate;
}

async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, "utf8")) as unknown;
}

function declarations(manifest: Record<string, unknown>): Array<{ dialect: HookDialect; value: unknown }> {
  const result: Array<{ dialect: HookDialect; value: unknown }> = [];
  for (const key of ["ninide", "dsh"] as const) {
    const namespace = hookRecord(manifest[key]);
    if (namespace?.hooks !== undefined) result.push({ dialect: "ninide", value: namespace.hooks });
  }
  return result;
}

async function materializeHookConfig(declaration: HookRuntimeRegistration): Promise<HookRuntimeConfig> {
  const value = hookRecord(declaration.config);
  const configPathValue = declaration.configPath ?? (typeof declaration.config === "string" ? declaration.config : typeof value?.configPath === "string" ? value.configPath : undefined);
  const defaultTimeoutMs = asPositiveInteger(value?.defaultTimeoutMs ?? declaration.defaultTimeoutMs, 600_000);
  const stderrSummaryMaxChars = asPositiveInteger(value?.stderrSummaryMaxChars ?? declaration.stderrSummaryMaxChars, 500);
  const model = typeof value?.model === "string" ? value.model : declaration.model;
  let raw: unknown = declaration.config;
  let configPath: string | undefined;
  const diagnostics: HookDiagnostic[] = [];
  try {
    if (configPathValue !== undefined) {
      configPath = resolveConfigPath(declaration.packageRoot, configPathValue);
      raw = await readJson(configPath);
    }
    const parsed = parseHookConfig(raw, declaration.dialect);
    diagnostics.push(...parsed.diagnostics);
    return {
      packageName: declaration.packageName,
      packageRoot: declaration.packageRoot,
      dialect: declaration.dialect,
      ...(configPath ? { configPath } : {}),
      defaultTimeoutMs,
      stderrSummaryMaxChars,
      ...(model ? { model } : {}),
      config: parsed.config,
      diagnostics,
    };
  } catch (error) {
    return {
      packageName: declaration.packageName,
      packageRoot: declaration.packageRoot,
      dialect: declaration.dialect,
      ...(configPath ? { configPath } : {}),
      defaultTimeoutMs,
      stderrSummaryMaxChars,
      ...(model ? { model } : {}),
      config: { dialect: declaration.dialect, events: {} },
      diagnostics: [{ level: "error", message: String(error) }],
    };
  }
}

export async function discoverHookConfigs(packageRoots: readonly string[]): Promise<HookRuntimeConfig[]> {
  const result: HookRuntimeConfig[] = [];
  for (const packageRoot of [...new Set(packageRoots.map((path) => resolve(path)))]) {
    let manifest: Record<string, unknown>;
    try { manifest = await readJson(join(packageRoot, "package.json")) as Record<string, unknown>; } catch { continue; }
    const packageName = typeof manifest.name === "string" ? manifest.name : packageRoot;
    for (const declaration of declarations(manifest)) {
      const value = hookRecord(declaration.value);
      const dialect = value?.dialect === "claude-code" || value?.dialect === "codex" ? value.dialect : declaration.dialect;
      result.push(await materializeHookConfig({
        packageName,
        packageRoot,
        dialect,
        config: declaration.value,
        ...(value?.configPath ? { configPath: value.configPath as string } : {}),
      }));
    }
  }
  for (const registration of listRegisteredHookConfigs()) result.push(await materializeHookConfig(registration));
  return result;
}

export function hookConfigDiagnostics(configs: readonly HookRuntimeConfig[]): HookDiagnostic[] {
  return configs.flatMap((config) => config.diagnostics.map((diagnostic) => ({ ...diagnostic, message: `${config.packageName}: ${diagnostic.message}` })));
}

export function hookConfigSummary(configs: readonly HookRuntimeConfig[]): Array<{ packageName: string; packageRoot: string; dialect: HookDialect; points: string[]; diagnostics: HookDiagnostic[] }> {
  return configs.map((config) => ({
    packageName: config.packageName,
    packageRoot: config.packageRoot,
    dialect: config.dialect,
    points: Object.keys(config.config.events),
    diagnostics: config.diagnostics,
  }));
}
