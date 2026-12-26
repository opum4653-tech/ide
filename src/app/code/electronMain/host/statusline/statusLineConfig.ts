/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { access, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { agentRoot, readJson, writeJson } from "../ninsorAgentResources/shared";
import { resolveScopedSettings } from "../ninsorAgentResources/managed";

export interface StatusLineConfig {
  type: "command";
  command: string;
  padding?: number;
  refreshInterval?: number;
}

const MAX_COMMAND_CHARS = 2000;

export function parseStatusLineConfig(raw: unknown): StatusLineConfig | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const record = raw as Record<string, unknown>;
  if (record.type !== "command") return undefined;
  if (typeof record.command !== "string") return undefined;
  const command = record.command.trim();
  if (!command || command.length > MAX_COMMAND_CHARS) return undefined;
  const result: StatusLineConfig = { type: "command", command };
  if (typeof record.padding === "number" && Number.isFinite(record.padding)) {
    result.padding = Math.max(0, Math.min(20, Math.floor(record.padding)));
  }
  if (typeof record.refreshInterval === "number" && Number.isFinite(record.refreshInterval) && record.refreshInterval >= 1) {
    result.refreshInterval = Math.min(3600, Math.floor(record.refreshInterval));
  }
  return result;
}

async function exists(target: string): Promise<boolean> {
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
    if (await exists(join(cursor, ".git"))) return cursor;
    const parent = dirname(cursor);
    if (parent === cursor) return resolve(cwd);
    cursor = parent;
  }
}

export async function resolveStatusLineConfig(cwd?: string | null): Promise<StatusLineConfig | undefined> {
  const settings = await resolveScopedSettings(cwd, join(agentRoot(), "settings.json"));
  return parseStatusLineConfig(settings.statusLine);
}

export async function saveStatusLineConfig(config: StatusLineConfig | undefined): Promise<StatusLineConfig | undefined> {
  const file = join(agentRoot(), "settings.json");
  const settings = await readJson<Record<string, unknown>>(file, {});
  if (config) settings.statusLine = config;
  else delete settings.statusLine;
  await writeJson(file, settings);
  return config;
}

export async function readStatusLineSettingText(cwd?: string | null): Promise<string> {
  const config = await resolveStatusLineConfig(cwd);
  return config ? JSON.stringify(config) : "";
}

export async function readUserSettingsText(file = join(agentRoot(), "settings.json")): Promise<string> {
  try {
    return await readFile(file, "utf8");
  } catch {
    return "";
  }
}
