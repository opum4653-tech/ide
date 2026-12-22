/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { lstat, readFile, readdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { product } from "@app/product";
import { access } from "node:fs/promises";

export interface ManagedRoots {
  root: string;
  settingsFile: string;
  instructionsFile: string;
  agentsDir: string;
  outputStylesDir: string;
}

const MANAGED_INSTRUCTIONS_MAX_BYTES = 256 * 1024;

/** Security keys that keep the stricter (true) value from any settings scope. */
export const STRICT_SETTING_KEYS = [
  "blockReadsOutsideWorkingDirectories",
  "blockWritesOutsideWorkingDirectories",
  "disableRemoteControl",
  "disableArtifact",
  "denyInsteadOfPrompting",
] as const;

/**
 * Resolve the organization-managed directory for this OS.
 * Windows: %ProgramData%/<Product>/  macOS: /Library/Application Support/<Product>/
 * Linux: /etc/<product>/  Override with NINSOR_MANAGED_DIR.
 */
export function managedRootDir(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): string {
  const override = env.NINSOR_MANAGED_DIR?.trim();
  if (override) return resolve(override);
  const folder = product.nameLong || product.nameShort || "Ninsor";
  if (platform === "win32") {
    const programData = env.ProgramData?.trim() || "C:\\ProgramData";
    return join(programData, folder);
  }
  if (platform === "darwin") {
    return join("/Library/Application Support", folder);
  }
  return join("/etc", (product.applicationName || folder).toLowerCase());
}

export function managedRoots(root = managedRootDir()): ManagedRoots {
  return {
    root,
    settingsFile: join(root, "managed-settings.json"),
    instructionsFile: join(root, "CLAUDE.md"),
    agentsDir: join(root, "agents"),
    outputStylesDir: join(root, "output-styles"),
  };
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

async function workspaceRootOf(cwd: string): Promise<string> {
  let cursor = resolve(cwd);
  while (true) {
    if (await pathExists(join(cursor, ".git"))) return cursor;
    const parent = dirname(cursor);
    if (parent === cursor) return resolve(cwd);
    cursor = parent;
  }
}

export function resolveManagedSettingsPath(root = managedRootDir()): string {
  return join(root, "managed-settings.json");
}

export interface ManagedSettingsResult {
  values: Record<string, unknown>;
  valid: boolean;
}

/** Read managed-settings.json. Invalid JSON keeps enforcement off for the file and reports valid=false. */
export async function readManagedSettings(root = managedRootDir()): Promise<ManagedSettingsResult> {
  const file = resolveManagedSettingsPath(root);
  let raw: string;
  try {
    raw = await readFile(file, "utf8");
  } catch {
    return { values: {}, valid: true };
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { values: {}, valid: false };
    return { values: parsed as Record<string, unknown>, valid: true };
  } catch {
    return { values: {}, valid: false };
  }
}

export interface SettingsScopes {
  user?: Record<string, unknown>;
  project?: Record<string, unknown>;
  local?: Record<string, unknown>;
  managed?: Record<string, unknown>;
}

/**
 * Merge settings scopes. Precedence: managed > local > project > user.
 * Invalid entries (wrong type) fall back to the next lower scope; security keys
 * keep the stricter true value from any scope.
 */
export function mergeSettingsScopes(scopes: SettingsScopes): Record<string, unknown> {
  const ordered = [scopes.user, scopes.project, scopes.local, scopes.managed];
  const result: Record<string, unknown> = {};
  for (const scope of ordered) {
    if (!scope || typeof scope !== "object") continue;
    for (const [key, value] of Object.entries(scope)) {
      if (value === undefined) continue;
      if (key === "permissions" && value && typeof value === "object" && !Array.isArray(value)) {
        const current = result.permissions && typeof result.permissions === "object" && !Array.isArray(result.permissions)
          ? (result.permissions as Record<string, unknown>)
          : {};
        result.permissions = { ...current, ...(value as Record<string, unknown>) };
        continue;
      }
      result[key] = value;
    }
  }
  for (const key of STRICT_SETTING_KEYS) {
    let strict = false;
    for (const scope of ordered) {
      if (!scope || typeof scope !== "object") continue;
      if ((scope as Record<string, unknown>)[key] === true) strict = true;
      const permissions = (scope as Record<string, unknown>).permissions;
      if (permissions && typeof permissions === "object" && (permissions as Record<string, unknown>)[key] === true) strict = true;
    }
    if (strict) {
      result[key] = true;
      const permissions = result.permissions && typeof result.permissions === "object"
        ? (result.permissions as Record<string, unknown>)
        : undefined;
      if (permissions && key in permissions) result.permissions = { ...permissions, [key]: true };
    }
  }
  return result;
}

async function readJsonObject(file: string): Promise<Record<string, unknown>> {
  try {
    const parsed = JSON.parse(await readFile(file, "utf8")) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Merged settings for one workspace: user, project shared, project local, then managed. */
export async function resolveScopedSettings(cwd: string | null | undefined, userSettingsFile: string): Promise<Record<string, unknown>> {
  const user = await readJsonObject(userSettingsFile);
  let project: Record<string, unknown> = {};
  let local: Record<string, unknown> = {};
  if (cwd && cwd.trim()) {
    const root = await workspaceRootOf(cwd);
    project = await readJsonObject(join(root, ".claude", "settings.json"));
    local = await readJsonObject(join(root, ".claude", "settings.local.json"));
  }
  const managed = (await readManagedSettings()).values;
  return mergeSettingsScopes({ user, project, local, managed });
}

async function readManagedFile(file: string, maxBytes: number): Promise<string | undefined> {
  try {
    const info = await lstat(file);
    if (!info.isFile() || info.isSymbolicLink() || info.size > maxBytes) return undefined;
    return await readFile(file, "utf8");
  } catch {
    return undefined;
  }
}

export async function readManagedInstructions(root = managedRootDir(), maxBytes = MANAGED_INSTRUCTIONS_MAX_BYTES): Promise<string> {
  const content = await readManagedFile(join(root, "CLAUDE.md"), maxBytes);
  return content?.trim() ? content : "";
}

export async function listManagedAgentFiles(root = managedRootDir()): Promise<Array<{ path: string; content: string }>> {
  let entries: import("node:fs").Dirent[] = [];
  try {
    entries = await readdir(join(root, "agents"), { withFileTypes: true });
  } catch {
    return [];
  }
  const result: Array<{ path: string; content: string }> = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".md")) continue;
    const file = join(root, "agents", entry.name);
    const content = await readManagedFile(file, 128 * 1024);
    if (content !== undefined) result.push({ path: file, content });
  }
  return result.sort((left, right) => left.path.localeCompare(right.path));
}
