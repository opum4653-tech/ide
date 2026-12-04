/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { realpath, rm, stat } from "node:fs/promises";
import { basename, isAbsolute, join, resolve } from "node:path";
import { agentRoot, assertResourcePath, readJson, safeName, writeJson } from "./shared";
import {
  downloadAndExtractTarball,
  installManagedPackage,
  removeManagedPackage,
  syncProfileExtension,
} from "./marketplaceManaged";
import {
  aggregateFromFirstHtml,
  fetchAndAggregateRemoteCatalog,
  looksLikeFullPiDevHtml,
  marketplaceScanRemote,
  parsePiDevPackageNames,
  parsePiDevPackagesFromHtml,
  readRemoteCache,
  REMOTE_CACHE_TTL_MS,
  type RemoteCatalogEntry,
} from "./marketplaceRemote";
import { listPlugins, scanPluginRoot } from "./marketplacePlugins";

export {
  listMarketplaceMcpServers,
  listPiPluginAgentFiles,
  listPiPluginResourcePaths,
  listPlugins,
  setPluginEnabled,
  type MarketplaceMcpServer,
  type PiPluginAgentFile,
  type PiPluginResourcePaths,
  type PluginRecord,
} from "./marketplacePlugins";
export {
  aggregateFromFirstHtml,
  fetchAndAggregateRemoteCatalog,
  looksLikeFullPiDevHtml,
  marketplaceScanRemote,
  parsePiDevPackageNames,
  parsePiDevPackagesFromHtml,
  type PiDevPackagePage,
} from "./marketplaceRemote";

type MarketplaceSource =
  | { name: string; kind: "local"; path: string; builtIn?: boolean }
  | { name: string; kind: "remote"; url: string; builtIn?: boolean };

const BUILTIN_MARKETPLACE_SOURCES: MarketplaceSource[] = [
  { name: "pi.dev", kind: "remote", url: "https://pi.dev/packages", builtIn: true },
];

export async function marketplaceRead(): Promise<{ sources: MarketplaceSource[] }> {
  const stored = await readJson<{ sources?: MarketplaceSource[] }>(join(agentRoot(), "marketplaces.json"), {});
  const storedSources = Array.isArray(stored.sources) ? stored.sources : [];
  const merged: MarketplaceSource[] = [...storedSources];
  for (const builtin of BUILTIN_MARKETPLACE_SOURCES) {
    if (!merged.some((entry) => entry.kind === "remote" && builtin.kind === "remote" && entry.url === builtin.url)) {
      merged.push(builtin);
    }
  }
  return { sources: merged };
}

export async function marketplaceWrite(value: { sources: MarketplaceSource[] }): Promise<void> {
  await writeJson(join(agentRoot(), "marketplaces.json"), value);
}

export async function marketplaceEnsureBuiltins(): Promise<{ sources: MarketplaceSource[] }> {
  const config = await marketplaceRead();
  await marketplaceWrite(config);
  return config;
}

export async function marketplaceAddSource(sourcePath: string): Promise<void> {
  const trimmed = sourcePath.trim();
  if (!trimmed) throw new Error("marketplace source is required");
  if (/^https?:\/\//i.test(trimmed)) {
    throw new Error(`remote marketplace sources are not supported: ${trimmed}`);
  }
  const absolute = await realpath(resolve(trimmed));
  if (!(await stat(absolute)).isDirectory()) throw new Error("marketplace source must be a directory");
  const current = await marketplaceRead();
  if (!current.sources.some((source) => source.kind === "local" && source.path === absolute)) {
    current.sources.push({ name: basename(absolute) || absolute, kind: "local", path: absolute });
  }
  await marketplaceWrite(current);
}

export async function marketplaceRemoveSource(sourcePath: string): Promise<void> {
  const current = await marketplaceRead();
  const absolute = await realpath(resolve(sourcePath)).catch(() => resolve(sourcePath));
  current.sources = current.sources.filter((source) => {
    if (source.builtIn) return true;
    if (source.kind === "local") return source.path !== absolute;
    return source.url !== sourcePath;
  });
  await marketplaceWrite(current);
}

function mapRemoteEntries(entries: readonly RemoteCatalogEntry[], installed: readonly { name: string; version?: string }[]) {
  return entries.map((entry) => {
    const existing = installed.find((item) => item.name === entry.name);
    return {
      name: entry.name,
      version: entry.version,
      description: entry.description,
      homepage: entry.homepage,
      tags: entry.tags,
      relativePath: entry.name,
      skillCount: 0,
      hasHooks: false,
      hasAgents: false,
      hasMcp: false,
      installStatus: existing ? "installed" : "available",
      installedVersion: existing?.version,
      remoteUrl: entry.tarball,
      remoteRef: entry.version,
    };
  });
}

export async function marketplaceScan(
  options: { force?: boolean; maxPages?: number; fetchImpl?: typeof fetch } = {},
): Promise<{ sources: Array<Record<string, unknown>> }> {
  const config = await marketplaceEnsureBuiltins();
  const sources: Array<Record<string, unknown>> = [];
  const installed = await listPlugins();
  for (const source of config.sources) {
    if (source.kind === "local") {
      try {
        const plugins = await scanPluginRoot(join(source.path, "plugins"), "user");
        sources.push({
          sourceName: source.name,
          sourceKind: source.kind,
          sourceKindValue: "local" as const,
          sourceUrlOrPath: source.path,
          builtIn: source.builtIn === true,
          plugins: plugins.map((plugin) => ({
            ...plugin,
            relativePath: plugin.root.slice(join(source.path, "plugins").length + 1),
            hasHooks: plugin.hookCount > 0,
            hasAgents: plugin.agentCount > 0,
            hasMcp: plugin.mcpServerCount > 0,
            installStatus: installed.some((item) => item.name === plugin.name) ? "installed" : "available",
          })),
        });
      } catch (error) {
        sources.push({
          sourceName: source.name,
          sourceKind: source.kind,
          sourceKindValue: "local" as const,
          sourceUrlOrPath: source.path,
          builtIn: source.builtIn === true,
          plugins: [],
          error: error instanceof Error ? error.message : String(error),
        });
      }
      continue;
    }

    if (!options.force) {
      const cached = await readRemoteCache(source.url);
      if (cached && Date.now() - Date.parse(cached.fetchedAt) < REMOTE_CACHE_TTL_MS) {
        sources.push({
          sourceName: "ninide://cached-remote",
          sourceKind: "cache",
          sourceKindValue: "cache" as const,
          sourceUrlOrPath: source.url,
          builtIn: source.builtIn === true,
          refreshedAt: cached.fetchedAt,
          ...(cached.totalPackages !== undefined ? { totalPackages: cached.totalPackages } : {}),
          ...(cached.totalPages !== undefined ? { totalPages: cached.totalPages } : {}),
          cacheOrigin: source.name,
          plugins: mapRemoteEntries(cached.entries, installed),
        });
        continue;
      }

      if (options.fetchImpl === undefined) {
        sources.push({
          sourceName: source.name,
          sourceKind: source.kind,
          sourceKindValue: "remote" as const,
          sourceUrlOrPath: source.url,
          builtIn: source.builtIn === true,
          plugins: [],
          requiresFetch: true,
        });
        continue;
      }
    }
    try {
      const remote = await marketplaceScanRemote(source.url, {
        ...(options.force !== undefined ? { force: options.force } : {}),
        ...(options.maxPages !== undefined ? { maxPages: options.maxPages } : {}),
        ...(options.fetchImpl !== undefined ? { fetchImpl: options.fetchImpl } : {}),
      });
      sources.push({
        sourceName: source.name,
        sourceKind: source.kind,
        sourceKindValue: "remote" as const,
        sourceUrlOrPath: source.url,
        builtIn: source.builtIn === true,
        refreshedAt: remote.refreshedAt,
        ...(remote.totalPackages !== undefined ? { totalPackages: remote.totalPackages } : {}),
        ...(remote.totalPages !== undefined ? { totalPages: remote.totalPages } : {}),
        plugins: mapRemoteEntries(remote.entries, installed),
      });
    } catch (error) {
      const cached = await readRemoteCache(source.url);
      sources.push({
        sourceName: source.name,
        sourceKind: source.kind,
        sourceKindValue: "remote" as const,
        sourceUrlOrPath: source.url,
        builtIn: source.builtIn === true,
        refreshedAt: cached?.fetchedAt,
        ...(cached?.totalPackages !== undefined ? { totalPackages: cached.totalPackages } : {}),
        ...(cached?.totalPages !== undefined ? { totalPages: cached.totalPages } : {}),
        plugins: mapRemoteEntries(cached?.entries ?? [], installed),
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return { sources };
}

export async function marketplaceAction(action: Record<string, unknown>): Promise<Record<string, unknown>> {
  const type = String(action.type ?? "");
  if (type === "add_source") {
    const source = String(action.url ?? action.sourceUrlOrPath ?? "");
    if (!source) throw new Error("marketplace source is required");
    await marketplaceAddSource(source);
    return { ok: true };
  }
  if (type === "remove_source") {
    const target = String(action.sourceUrlOrPath ?? "");
    const config = await marketplaceRead();
    const builtin = config.sources.find((entry) => {
      if (!entry.builtIn) return false;
      if (entry.kind === "local") return entry.path === target;
      if (entry.kind === "remote") return entry.url === target;
      return false;
    });
    if (builtin) throw new Error(`${builtin.name} is a built-in marketplace and cannot be removed`);
    await marketplaceRemoveSource(target);
    return { ok: true };
  }
  if (type === "refresh") return marketplaceScan();
  const sourceValue = String(action.sourceUrlOrPath ?? "").trim();
  const isRemote = /^https?:\/\//i.test(sourceValue);
  const configured = await marketplaceRead();
  if (isRemote) {
    const registered = configured.sources.find((entry) => entry.kind === "remote" && entry.url === sourceValue);
    if (!registered) throw new Error("marketplace source is not registered");
    const pluginName = safeName(String(action.pluginRelativePath ?? ""));
    if (!pluginName) throw new Error("pluginRelativePath is required");
    const targetRoot = join(agentRoot(), "plugins", pluginName);
    if (type === "install" || type === "update") {
      const remote = await marketplaceScanRemote(sourceValue, { force: true });
      const entry = remote.entries.find((item) => item.name === pluginName);
      if (!entry) throw new Error(`plugin not found in marketplace: ${pluginName}`);
      if (!entry.tarball) throw new Error(`plugin ${pluginName} has no tarball on npm registry`);
      const tmpDir = await downloadAndExtractTarball(entry.tarball);
      try {
        await installManagedPackage(tmpDir, targetRoot, true);
      } finally {
        await rm(tmpDir, { recursive: true, force: true });
      }
      const sync = await syncProfileExtension(entry.name, true);
      return {
        ok: true,
        path: targetRoot,
        version: entry.version,
        ...(sync.synced ? { piPriorityEnabled: true, capability: sync.capability } : {}),
      };
    }
    if (type === "uninstall") {
      await removeManagedPackage(targetRoot);
      const sync = await syncProfileExtension(pluginName, false);
      return sync.synced ? { ok: true, piPriorityEnabled: false, capability: sync.capability } : { ok: true };
    }
    throw new Error(`unsupported marketplace action: ${type}`);
  }
  if (!sourceValue) throw new Error("marketplace source is required");
  const source = await realpath(resolve(sourceValue)).catch(() => "");
  const registered = configured.sources.find((entry) => entry.kind === "local" && resolve(entry.path) === source);
  if (!registered) throw new Error("marketplace source is not registered");
  const relativePath = String(action.pluginRelativePath ?? "");
  if (!relativePath || isAbsolute(relativePath)) throw new Error("pluginRelativePath must be relative");
  const pluginsRoot = await realpath(join(source, "plugins"));
  const sourceRoot = await assertResourcePath(join(pluginsRoot, relativePath), [pluginsRoot]);
  if (!(await stat(sourceRoot)).isDirectory()) throw new Error("marketplace plugin must be a directory");
  const pluginName = safeName(basename(sourceRoot) || "plugin");
  const targetRoot = join(agentRoot(), "plugins", pluginName);
  if (type === "install" || type === "update") {
    await installManagedPackage(sourceRoot, targetRoot, false);
    const sync = await syncProfileExtension(pluginName, true);
    return {
      ok: true,
      path: targetRoot,
      ...(sync.synced ? { piPriorityEnabled: true, capability: sync.capability } : {}),
    };
  }
  if (type === "uninstall") {
    await removeManagedPackage(targetRoot);
    const sync = await syncProfileExtension(pluginName, false);
    return sync.synced ? { ok: true, piPriorityEnabled: false, capability: sync.capability } : { ok: true };
  }
  throw new Error(`unsupported marketplace action: ${type}`);
}
