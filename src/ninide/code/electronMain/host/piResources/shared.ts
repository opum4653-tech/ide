/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { realpathSync } from "node:fs";
import { mkdir, readFile, readdir, realpath, rename, writeFile } from "node:fs/promises";
import { isAbsolute, dirname, join, relative, resolve, sep } from "node:path";
import { McpAuthStore, McpRegistry, agentHome, createPlatformSecretStore } from "@ninide/storage";
import { HostCoreSecretStoreBridge } from "../bridges/agentSecretStoreBridge";
import { defaultAgentWorkspaceDir } from "../hostModules/core/hostPaths";

export { agentHome };

export function piRoot(): string {

  return agentHome();
}

export function agentRoot(): string {
  return piRoot();
}

const mcpRegistryPromises = new Map<string, Promise<McpRegistry>>();
const mcpAuthStorePromises = new Map<string, Promise<McpAuthStore>>();

export function mcpRegistry(): Promise<McpRegistry> {
  const path = join(agentRoot(), "ninide.sqlite");
  const existing = mcpRegistryPromises.get(path);
  if (existing) return existing;
  const created = Promise.resolve(new McpRegistry(path));
  mcpRegistryPromises.set(path, created);
  return created;
}

export function mcpAuthStore(): Promise<McpAuthStore> {
  const databasePath = join(agentRoot(), "ninide.sqlite");
  const existing = mcpAuthStorePromises.get(databasePath);
  if (existing) return existing;

  const fallbackSecretStore = createPlatformSecretStore({ service: "NinIDE MCP" });
  const secretStore = new HostCoreSecretStoreBridge(fallbackSecretStore);
  const created = Promise.resolve(new McpAuthStore({
    databasePath,
    secretStore,
    legacyPath: join(agentRoot(), "mcp-auth.json"),
  }));
  mcpAuthStorePromises.set(databasePath, created);
  return created;
}

export async function closeMcpRegistries(): Promise<void> {
  const entries = [...mcpRegistryPromises.values()];
  mcpRegistryPromises.clear();
  for (const entry of entries) await entry.then((registry) => registry.close()).catch(() => undefined);
  const authEntries = [...mcpAuthStorePromises.values()];
  mcpAuthStorePromises.clear();
  for (const entry of authEntries) await entry.then((store) => store.close()).catch(() => undefined);
}

let lastSyncedWorkspaceRoot: string | null = null;

export function workspaceRoot(cwd?: string | null): string {
  const root = resolve(cwd || defaultAgentWorkspaceDir());
  void syncWorkspaceRootToHostCore(root);
  return root;
}

async function syncWorkspaceRootToHostCore(root: string): Promise<void> {
  if (lastSyncedWorkspaceRoot === root) return;
  lastSyncedWorkspaceRoot = root;
  try {
    const { workspaceSetRootViaBridge } = await import("../bridges/agentWorkspaceBridge");
    await workspaceSetRootViaBridge(root);
  } catch {
     
  }
}

export async function readJson<T>(file: string, fallback: T): Promise<T> {
  try { return JSON.parse(await readFile(file, "utf8")) as T; } catch { return fallback; }
}

export async function writeJson(file: string, value: unknown, mode?: number): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { encoding: "utf8", mode });
  await rename(temporary, file);
}

function canonicalizeSync(input: string): string {
  const absolute = resolve(input);
  let current = absolute;
  const tail: string[] = [];
  for (;;) {
    try {
      const real = realpathSync(current);
      return tail.length ? join(real, ...tail.reverse()) : real;
    } catch {
      const parent = dirname(current);
      if (parent === current) return absolute;
      tail.push(current.slice(parent.length + 1));
      current = parent;
    }
  }
}

async function canonicalize(input: string): Promise<string> {
  const absolute = resolve(input);
  let current = absolute;
  const tail: string[] = [];
  for (;;) {
    try {
      const real = await realpath(current);
      return tail.length ? join(real, ...tail.reverse()) : real;
    } catch {
      const parent = dirname(current);
      if (parent === current) return absolute;
      tail.push(current.slice(parent.length + 1));
      current = parent;
    }
  }
}

function canonicalizeParentSync(input: string): string {
  const absolute = resolve(input);
  const parent = dirname(absolute);
  if (parent === absolute) return absolute;
  return join(canonicalizeSync(parent), absolute.slice(parent.length + 1));
}

async function canonicalizeParent(input: string): Promise<string> {
  const absolute = resolve(input);
  const parent = dirname(absolute);
  if (parent === absolute) return absolute;
  return join(await canonicalize(parent), absolute.slice(parent.length + 1));
}

function isWithin(base: string, target: string): boolean {
  const rel = relative(base, target);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !rel.startsWith("../") && !isAbsolute(rel));
}

export function within(root: string, candidate: string): string {
  const base = canonicalizeSync(root);
  const target = canonicalizeParentSync(candidate);
  if (isWithin(base, target)) return target;
  throw new Error(`path is outside allowed root: ${target}`);
}

export async function withinReal(root: string, candidate: string): Promise<string> {
  const base = await canonicalize(root);
  const target = await canonicalizeParent(candidate);
  if (isWithin(base, target)) return target;
  throw new Error(`path is outside allowed root: ${target}`);
}

export async function assertResourcePath(candidate: string, allowedRoots: string[]): Promise<string> {
  if (!allowedRoots.length) throw new Error("no allowed resource roots");
  void shadowCheckWorkspace(candidate);
  let lastError: unknown;
  for (const root of allowedRoots) {
    try { return await withinReal(root, candidate); } catch (error) { lastError = error; }
  }
  throw lastError instanceof Error ? lastError : new Error("resource path is outside allowed roots");
}

async function shadowCheckWorkspace(candidate: string): Promise<void> {
  if (process.env.NINIDE_WORKSPACE_SHADOW !== "1") return;
  try {
    const { workspaceCheckViaBridge } = await import("../bridges/agentWorkspaceBridge");
    const verdict = await workspaceCheckViaBridge(candidate);
    if (verdict) {
      console.debug("[workspace-shadow] host-core verdict", {
        candidate,
        inWorkspace: verdict.inWorkspace,
        exists: verdict.exists,
        ignored: verdict.ignored,
      });
    }
  } catch {
     
  }
}

export function safeName(value: string): string {
  const name = value.trim();
  if (!name || name === "." || name === ".." || /[\\/]/.test(name)) throw new Error("invalid resource name");
  return name;
}

export async function filesIn(root: string, suffix: string): Promise<string[]> {
  try {
    return (await readdir(root, { withFileTypes: true }))
      .filter((entry) => entry.isFile() && entry.name.endsWith(suffix))
      .map((entry) => join(root, entry.name));
  } catch { return []; }
}

export async function writeTextAtomic(file: string, content: string): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temporary, content, "utf8");
  await rename(temporary, file);
}

