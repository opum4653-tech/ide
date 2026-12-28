/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFile, readdir, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseHookConfig } from "@app/pluginHost";
import { agentRoot, pluginsDir, readJson, workspaceRoot, writeJson } from "./shared";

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
  commandCount: number;
  commandNames: string[];
  hookCount: number;
  hookPoints: string[];
  hookDiagnostics: Array<{ level: string; message: string; event?: string; matcher?: string }>;
  mcpServerCount: number;
};

export interface NinsorAgentPluginResourcePaths {
  plugin: PluginRecord;
  extensions: string[];
  skills: string[];
  prompts: string[];
  themes: string[];
}

export interface NinsorAgentPluginAgentFile {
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

async function existingDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

async function readPluginManifest(pluginRoot: string): Promise<Record<string, unknown>> {
  const pkg = await readJson<Record<string, unknown>>(join(pluginRoot, "package.json"), {});
  const claude = await readJson<Record<string, unknown>>(join(pluginRoot, ".claude-plugin", "plugin.json"), {});
  const codex = await readJson<Record<string, unknown>>(join(pluginRoot, ".codex-plugin", "plugin.json"), {});
  return { ...claude, ...codex, ...pkg };
}

async function readPluginMcpServersMap(pluginRoot: string): Promise<Record<string, Record<string, unknown>>> {
  const dotMcp = await readJson<McpConfig>(join(pluginRoot, ".mcp.json"), {});
  const plainMcp = await readJson<McpConfig>(join(pluginRoot, "mcp.json"), {});
  const manifest = await readPluginManifest(pluginRoot);
  const inlineMcp =
    manifest.mcpServers && typeof manifest.mcpServers === "object" && !Array.isArray(manifest.mcpServers)
      ? (manifest.mcpServers as Record<string, Record<string, unknown>>)
      : {};
  const merged: Record<string, Record<string, unknown>> = {
    ...inlineMcp,
    ...(plainMcp.mcpServers ?? {}),
    ...(dotMcp.mcpServers ?? {}),
  };
  return merged;
}

export async function listMarketplaceMcpServers(cwd?: string | null): Promise<MarketplaceMcpServer[]> {
  const result: MarketplaceMcpServer[] = [];
  for (const plugin of await listPlugins(cwd)) {
    if (!plugin.enabled) continue;
    const servers = await readPluginMcpServersMap(plugin.root);
    for (const [name, server] of Object.entries(servers)) {
      if (!server || typeof server !== "object" || Array.isArray(server)) continue;
      result.push({ name, config: { ...server }, plugin });
    }
  }
  return result.sort((left, right) => left.name.localeCompare(right.name) || left.plugin.name.localeCompare(right.plugin.name));
}

export async function listMarketplaceSkillRoots(cwd?: string | null): Promise<Array<{ plugin: PluginRecord; path: string }>> {
  const result: Array<{ plugin: PluginRecord; path: string }> = [];
  for (const plugin of await listPlugins(cwd)) {
    if (!plugin.enabled) continue;
    const manifest = await readPluginManifest(plugin.root);
    const paths = await manifestResourcePaths(plugin.root, manifest, "skills");
    for (const p of paths) {
      result.push({ plugin, path: p });
    }
  }
  return result;
}

export async function listMarketplaceRuleDirs(cwd?: string | null): Promise<string[]> {
  const result: string[] = [];
  for (const plugin of await listPlugins(cwd)) {
    if (!plugin.enabled) continue;
    const rulesPath = join(plugin.root, "rules");
    if (await existingDirectory(rulesPath)) {
      result.push(rulesPath);
    }
  }
  return result;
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
  const topDeclared = manifest[field];
  const rawList = Array.isArray(declared) ? declared : Array.isArray(topDeclared) ? topDeclared : undefined;
  if (rawList && rawList.every((entry) => typeof entry === "string")) {
    const candidates = rawList.map((entry) => resolve(root, entry));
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
  return (await existingDirectory(convention)) ? [convention] : [];
}

export async function listNinsorPluginResourcePaths(cwd?: string | null): Promise<NinsorAgentPluginResourcePaths[]> {
  const plugins = await listPlugins(cwd);
  const result: NinsorAgentPluginResourcePaths[] = [];
  for (const plugin of plugins) {
    if (!plugin.enabled) continue;
    const manifest = await readPluginManifest(plugin.root);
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

export async function listNinsorPluginAgentFiles(cwd?: string | null): Promise<NinsorAgentPluginAgentFile[]> {
  const result: NinsorAgentPluginAgentFile[] = [];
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

export async function listNinsorPluginCommandFiles(cwd?: string | null): Promise<NinsorAgentPluginAgentFile[]> {
  const result: NinsorAgentPluginAgentFile[] = [];
  for (const plugin of await listPlugins(cwd)) {
    if (!plugin.enabled) continue;
    const root = join(plugin.root, "commands");
    let entries: import("node:fs").Dirent[] = [];
    try { entries = await readdir(root, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries.filter((item) => item.isFile() && item.name.endsWith(".md")).sort((left, right) => left.name.localeCompare(right.name))) {
      const path = join(root, entry.name);
      try {
        result.push({ plugin, path, content: await readFile(path, "utf8") });
      } catch { /* ignore unreadable command files */ }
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
  for (const namespaceName of ["app", "dsh"]) {
    const namespace = manifest[namespaceName];
    if (namespace && typeof namespace === "object" && !Array.isArray(namespace)) {
      const hooks = (namespace as Record<string, unknown>).hooks;
      if (hooks !== undefined) declarations.push(hooks);
    }
  }
  if (typeof manifest.hooks === "string") {
    declarations.push(manifest.hooks);
  }
  const hooksJson = await readJson<unknown>(join(root, "hooks", "hooks.json"), undefined);
  if (hooksJson !== undefined) declarations.push(hooksJson);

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
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const pluginRoot = join(root, entry.name);
    const manifest = await readPluginManifest(pluginRoot);
    const skills = await readdir(join(pluginRoot, "skills"), { withFileTypes: true }).catch(() => [] as import("node:fs").Dirent[]);
    const agents = await directoryCount(join(pluginRoot, "agents"), ".md");
    const commands = await directoryCount(join(pluginRoot, "commands"), ".md");
    const mcpServers = await readPluginMcpServersMap(pluginRoot);
    const hookSummary = await manifestHookSummary(pluginRoot, manifest);
    const conventionHooks = await directoryCount(join(pluginRoot, "hooks"));
    const pluginName = typeof manifest.name === "string" ? manifest.name : entry.name;
    result.push({
      name: pluginName,
      id: typeof manifest.id === "string" ? manifest.id : entry.name,
      root: pluginRoot,
      scope,
      trusted: manifest.trusted !== false,
      enabled: !disabled.has(entry.name) && !disabled.has(pluginName),
      version: typeof manifest.version === "string" ? manifest.version : undefined,
      description: typeof manifest.description === "string" ? manifest.description : undefined,
      skillCount: skills.filter((item) => item.isDirectory()).length,
      skillNames: skills.filter((item) => item.isDirectory()).map((item) => item.name),
      agentCount: agents.length,
      agentNames: agents.map((name) => name.replace(/\.md$/, "")),
      commandCount: commands.length,
      commandNames: commands.map((name) => name.replace(/\.md$/, "")),
      hookCount: hookSummary.count || conventionHooks.length,
      hookPoints: hookSummary.points,
      hookDiagnostics: hookSummary.diagnostics,
      mcpServerCount: Object.keys(mcpServers).length,
    });
  }
  return result;
}

export async function listPlugins(cwd?: string | null): Promise<PluginRecord[]> {
  const canonicalUserPlugins = resolve(pluginsDir());
  const legacyUserPlugins = resolve(join(agentRoot(), "plugins"));
  const roots: Array<[string, "user" | "project"]> = [[canonicalUserPlugins, "user"]];
  if (legacyUserPlugins !== canonicalUserPlugins) {
    roots.push([legacyUserPlugins, "user"]);
  }
  if (cwd) roots.push([join(workspaceRoot(cwd), ".pi", "plugins"), "project"]);
  const scanned = (await Promise.all(roots.map(([root, scope]) => scanPluginRoot(root, scope)))).flat();
  const seen = new Set<string>();
  const deduped: PluginRecord[] = [];
  for (const item of scanned) {
    const key = `${item.scope}:${item.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(item);
  }
  return deduped.sort((a, b) => a.name.localeCompare(b.name));
}

export async function setPluginEnabled(name: string, enabled: boolean): Promise<void> {
  const file = join(agentRoot(), "settings.json");
  const settings = await readJson<Record<string, unknown>>(file, {});
  const disabled = new Set(Array.isArray(settings.disabledPlugins) ? settings.disabledPlugins.filter((value): value is string => typeof value === "string") : []);
  if (enabled) disabled.delete(name); else disabled.add(name);
  settings.disabledPlugins = [...disabled];
  await writeJson(file, settings);
}
