/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFile, readdir, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseHookConfig } from "@ninide/plugin-host";
import { agentRoot, readJson, workspaceRoot, writeJson } from "./shared";

export type PluginRecord = {
  name: string;
  id?: string;
  root: string;
  scope: "user" | "project";
  trusted: boolean;
  enabled: boolean;
  version?: string;
  description?: string;
  skillCount: number;
  skillNames: string[];
  agentCount: number;
  agentNames: string[];
  hookCount: number;
  hookPoints: string[];
  hookDiagnostics: Array<{ level: string; message: string; event?: string; matcher?: string }>;
  mcpServerCount: number;
};

export interface PiPluginResourcePaths {
  plugin: PluginRecord;
  extensions: string[];
  skills: string[];
  prompts: string[];
  themes: string[];
}

export interface PiPluginAgentFile {
  plugin: PluginRecord;
  path: string;
  content: string;
}

export interface MarketplaceMcpServer {
  name: string;
  config: Record<string, unknown>;
  plugin: PluginRecord;
}

type McpConfig = { mcpServers?: Record<string, Record<string, unknown>> } & Record<string, unknown>;

export async function listMarketplaceMcpServers(cwd?: string | null): Promise<MarketplaceMcpServer[]> {
  const result: MarketplaceMcpServer[] = [];
  for (const plugin of await listPlugins(cwd)) {
    if (!plugin.enabled) continue;
    const config = await readJson<McpConfig>(join(plugin.root, "mcp.json"), { mcpServers: {} });
    for (const [name, server] of Object.entries(config.mcpServers ?? {})) {
      if (!server || typeof server !== "object" || Array.isArray(server)) continue;
      result.push({ name, config: { ...server }, plugin });
    }
  }
  return result.sort((left, right) => left.name.localeCompare(right.name) || left.plugin.name.localeCompare(right.plugin.name));
}

async function manifestResourcePaths(
  root: string,
  manifest: Record<string, unknown>,
  field: "extensions" | "skills" | "prompts" | "themes",
): Promise<string[]> {
  const pi = manifest.pi;
  const declared = pi && typeof pi === "object" && !Array.isArray(pi)
    ? (pi as Record<string, unknown>)[field]
    : undefined;
  if (Array.isArray(declared) && declared.every((entry) => typeof entry === "string")) {
    const candidates = declared.map((entry) => resolve(root, entry));
    const checks = await Promise.all(candidates.map(async (entry) => {
      try {
        return (await stat(entry)).isDirectory() || field === "extensions" ? entry : undefined;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
        throw error;
      }
    }));
    return checks.filter((entry): entry is string => entry !== undefined);
  }
  const convention = join(root, field);
  const existingDirectory = async (path: string): Promise<boolean> => {
    try {
      return (await stat(path)).isDirectory();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
      throw error;
    }
  };
  return (await existingDirectory(convention)) ? [convention] : [];
}

export async function listPiPluginResourcePaths(cwd?: string | null): Promise<PiPluginResourcePaths[]> {
  const plugins = await listPlugins(cwd);
  const result: PiPluginResourcePaths[] = [];
  for (const plugin of plugins) {
    if (!plugin.enabled) continue;
    const manifest = await readJson<Record<string, unknown>>(join(plugin.root, "package.json"), {});
    const [extensions, skills, prompts, themes] = await Promise.all([
      manifestResourcePaths(plugin.root, manifest, "extensions"),
      manifestResourcePaths(plugin.root, manifest, "skills"),
      manifestResourcePaths(plugin.root, manifest, "prompts"),
      manifestResourcePaths(plugin.root, manifest, "themes"),
    ]);
    result.push({ plugin, extensions, skills, prompts, themes });
  }
  return result;
}

export async function listPiPluginAgentFiles(cwd?: string | null): Promise<PiPluginAgentFile[]> {
  const result: PiPluginAgentFile[] = [];
  for (const plugin of await listPlugins(cwd)) {
    if (!plugin.enabled) continue;
    const root = join(plugin.root, "agents");
    let entries: import("node:fs").Dirent[] = [];
    try { entries = await readdir(root, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries.filter((item) => item.isFile() && item.name.endsWith(".md")).sort((left, right) => left.name.localeCompare(right.name))) {
      const path = join(root, entry.name);
      try {
        result.push({ plugin, path, content: await readFile(path, "utf8") });
      } catch { /* ignore unreadable agent files */ }
    }
  }
  return result.sort((left, right) => left.path.localeCompare(right.path));
}

async function directoryCount(root: string, suffix?: string): Promise<string[]> {
  try {
    const entries = await readdir(root, { withFileTypes: true });
    return entries.filter((entry) => entry.isFile() && (!suffix || entry.name.endsWith(suffix))).map((entry) => entry.name);
  } catch { return []; }
}

async function manifestHookSummary(root: string, manifest: Record<string, unknown>): Promise<{
  count: number;
  points: string[];
  diagnostics: Array<{ level: string; message: string; event?: string; matcher?: string }>;
}> {
  const declarations: unknown[] = [];
  for (const namespaceName of ["ninide", "dsh"]) {
    const namespace = manifest[namespaceName];
    if (namespace && typeof namespace === "object" && !Array.isArray(namespace)) {
      const hooks = (namespace as Record<string, unknown>).hooks;
      if (hooks !== undefined) declarations.push(hooks);
    }
  }
  const summaries = [];
  for (const declaration of declarations) {
    let value = declaration;
    if (typeof declaration === "string") {
      try { value = JSON.parse(await readFile(resolve(root, declaration), "utf8")) as unknown; } catch { /* ignore */ }
    }
    summaries.push(parseHookConfig(value));
  }
  const points = [...new Set(summaries.flatMap((summary) => Object.keys(summary.config.events)))];
  const diagnostics = summaries.flatMap((summary) => summary.diagnostics);
  const count = summaries.reduce(
    (total, summary) =>
      total + Object.values(summary.config.events).flatMap((groups) => groups ?? []).reduce((groupTotal, group) => groupTotal + group.hooks.length, 0),
    0,
  );
  return { count, points, diagnostics };
}

export async function scanPluginRoot(root: string, scope: "user" | "project"): Promise<PluginRecord[]> {
  let entries: import("node:fs").Dirent[] = [];
  try { entries = await readdir(root, { withFileTypes: true }); } catch { return []; }
  const settings = await readJson<Record<string, unknown>>(join(agentRoot(), "settings.json"), {});
  const disabled = new Set(Array.isArray(settings.disabledPlugins) ? settings.disabledPlugins.filter((value): value is string => typeof value === "string") : []);
  const result: PluginRecord[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const pluginRoot = join(root, entry.name);
    const manifest = await readJson<Record<string, unknown>>(join(pluginRoot, "package.json"), {});
    const skills = await readdir(join(pluginRoot, "skills"), { withFileTypes: true }).catch(() => [] as import("node:fs").Dirent[]);
    const agents = await directoryCount(join(pluginRoot, "agents"), ".md");
    const mcp = await readJson<Record<string, unknown>>(join(pluginRoot, "mcp.json"), {});
    const hookSummary = await manifestHookSummary(pluginRoot, manifest);
    const conventionHooks = await directoryCount(join(pluginRoot, "hooks"));
    result.push({
      name: typeof manifest.name === "string" ? manifest.name : entry.name,
      id: typeof manifest.id === "string" ? manifest.id : entry.name,
      root: pluginRoot,
      scope,
      trusted: manifest.trusted !== false,
      enabled: !disabled.has(entry.name) && !disabled.has(String(manifest.name ?? entry.name)),
      version: typeof manifest.version === "string" ? manifest.version : undefined,
      description: typeof manifest.description === "string" ? manifest.description : undefined,
      skillCount: skills.filter((item) => item.isDirectory()).length,
      skillNames: skills.filter((item) => item.isDirectory()).map((item) => item.name),
      agentCount: agents.length,
      agentNames: agents.map((name) => name.replace(/\.md$/, "")),
      hookCount: hookSummary.count || conventionHooks.length,
      hookPoints: hookSummary.points,
      hookDiagnostics: hookSummary.diagnostics,
      mcpServerCount: mcp.mcpServers && typeof mcp.mcpServers === "object" ? Object.keys(mcp.mcpServers).length : 0,
    });
  }
  return result;
}

export async function listPlugins(cwd?: string | null): Promise<PluginRecord[]> {
  const roots: Array<[string, "user" | "project"]> = [[join(agentRoot(), "plugins"), "user"]];
  if (cwd) roots.push([join(workspaceRoot(cwd), ".pi", "plugins"), "project"]);
  return (await Promise.all(roots.map(([root, scope]) => scanPluginRoot(root, scope)))).flat().sort((a, b) => a.name.localeCompare(b.name));
}

export async function setPluginEnabled(name: string, enabled: boolean): Promise<void> {
  const file = join(agentRoot(), "settings.json");
  const settings = await readJson<Record<string, unknown>>(file, {});
  const disabled = new Set(Array.isArray(settings.disabledPlugins) ? settings.disabledPlugins.filter((value): value is string => typeof value === "string") : []);
  if (enabled) disabled.delete(name); else disabled.add(name);
  settings.disabledPlugins = [...disabled];
  await writeJson(file, settings);
}
