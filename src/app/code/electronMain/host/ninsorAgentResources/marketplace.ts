/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { realpath, rm, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { agentRoot, assertResourcePath, pluginsDir, readJson, safeName, writeJson } from "./shared";
import {
  downloadAndExtractTarball,
  installManagedPackage,
  removeManagedPackage,
  syncProfileExtension,
} from "./marketplaceManaged";
import {
  aggregateFromFirstHtml,
  fetchAndAggregateRemoteCatalog,
  looksLikeFullNinsorDevHtml,
  marketplaceScanRemote,
  parseNinsorDevPackageNames,
  parseNinsorDevPackagesFromHtml,
  readRemoteCache,
  REMOTE_CACHE_TTL_MS,
  type RemoteCatalogEntry,
} from "./marketplaceRemote";
import {
  deriveOfficialIconUrl,
  isNpmSearchRegistryUrl,
  isOfficialMcpRegistryUrl,
  OFFICIAL_ANTHROPIC_SKILLS_URL,
  OFFICIAL_CLAUDE_MARKETPLACE_URL,
  OFFICIAL_MCP_REGISTRY_URL,
  OFFICIAL_NPM_PI_REGISTRY_URL,
  OFFICIAL_OPENAI_PLUGINS_URL,
  parseGitHubRepoSlug,
  resolveNpmTarballUrl,
  stageGitPluginDirectory,
  stageOfficialMcpRegistryPlugin,
} from "./marketplaceOfficial";
import { listPlugins, scanPluginRoot } from "./marketplacePlugins";

export {
  listMarketplaceMcpServers,
  listMarketplaceRuleDirs,
  listMarketplaceSkillRoots,
  listNinsorPluginAgentFiles,
  listNinsorPluginCommandFiles,
  listNinsorPluginResourcePaths,
  listPlugins,
  setPluginEnabled,
  type MarketplaceMcpServer,
  type NinsorAgentPluginAgentFile,
  type NinsorAgentPluginResourcePaths,
  type PluginRecord,
} from "./marketplacePlugins";
export {
  aggregateFromFirstHtml,
  fetchAndAggregateRemoteCatalog,
  looksLikeFullNinsorDevHtml,
  marketplaceScanRemote,
  parseNinsorDevPackageNames,
  parseNinsorDevPackagesFromHtml,
  type NinsorAgentDevPackagePage,
} from "./marketplaceRemote";

type MarketplaceSource =
  | { name: string; kind: "local"; path: string; builtIn?: boolean }
  | { name: string; kind: "remote"; url: string; builtIn?: boolean };

const BUILTIN_MARKETPLACE_SOURCES: MarketplaceSource[] = [
  { name: "Official MCP Registry", kind: "remote", url: OFFICIAL_MCP_REGISTRY_URL, builtIn: true },
  { name: "Anthropic Official Plugins", kind: "remote", url: OFFICIAL_CLAUDE_MARKETPLACE_URL, builtIn: true },
  { name: "Anthropic Official Skills", kind: "remote", url: OFFICIAL_ANTHROPIC_SKILLS_URL, builtIn: true },
  { name: "OpenAI Official Plugins", kind: "remote", url: OFFICIAL_OPENAI_PLUGINS_URL, builtIn: true },
  { name: "Official Pi npm Packages", kind: "remote", url: OFFICIAL_NPM_PI_REGISTRY_URL, builtIn: true },
];

export async function marketplaceRead(): Promise<{ sources: MarketplaceSource[] }> {
  const stored = await readJson<{ sources?: MarketplaceSource[] }>(join(agentRoot(), "marketplaces.json"), {});
  const storedSources = Array.isArray(stored.sources) ? stored.sources : [];
  // Filter out stale legacy pi.dev HTML source if no longer built-in
  const merged: MarketplaceSource[] = storedSources.filter(
    (entry) => !(entry.builtIn && entry.kind === "remote" && entry.url === "https://pi.dev/packages"),
  );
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
    const parsed = new URL(trimmed);
    const gh = parseGitHubRepoSlug(trimmed);
    if (!gh && !isOfficialMcpRegistryUrl(trimmed) && !isNpmSearchRegistryUrl(trimmed)) {
      throw new Error("Remote marketplace must be a GitHub repository URL (https://github.com/owner/repo) or an official registry URL");
    }
    const name = gh ? `${gh.owner}/${gh.repo}` : parsed.hostname;
    const current = await marketplaceRead();
    if (!current.sources.some((source) => source.kind === "remote" && source.url === trimmed)) {
      current.sources.push({ name, kind: "remote", url: trimmed });
    }
    await marketplaceWrite(current);
    return;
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

function mapRemoteEntries(entries: readonly RemoteCatalogEntry[], installed: readonly { name: string; version?: string; id?: string }[]) {
  return entries.map((entry) => {
    const safeId = safeName(entry.name.split("/").pop() || entry.name);
    const existing = installed.find(
      (item) => item.name === entry.name || item.id === entry.name || item.id === safeId || item.name === safeId,
    );
    const tags = entry.tags ?? [];
    const hasMcp = entry.type === "mcp" || tags.includes("mcp");
    return {
      name: entry.name,
      version: entry.version,
      description: entry.description,
      homepage: entry.homepage,
      iconUrl: entry.iconUrl ?? deriveOfficialIconUrl(entry.homepage, undefined, entry.repoUrl),
      author: entry.author,
      category: entry.type,
      tags,
      relativePath: entry.name,
      skillCount: entry.type === "skill" ? 1 : 0,
      hasHooks: false,
      hasAgents: false,
      hasMcp,
      installStatus: existing ? "installed" : "available",
      installedVersion: existing?.version,
      remoteUrl: entry.repoUrl ?? entry.tarball,
      remoteRef: entry.tarball ?? entry.version,
    };
  });
}

const backgroundRemoteRefreshes = new Map<string, Promise<unknown>>();
const NON_FORCED_REMOTE_WAIT_MS = 1_200;

function startBackgroundRemoteRefresh(
  sourceUrl: string,
  options: { maxPages?: number; fetchImpl?: typeof fetch },
): Promise<{
  entries: RemoteCatalogEntry[];
  refreshedAt: string;
  totalPackages?: number;
  totalPages?: number;
}> {
  const existing = backgroundRemoteRefreshes.get(sourceUrl);
  if (existing) return existing as ReturnType<typeof startBackgroundRemoteRefresh>;
  const pending = marketplaceScanRemote(sourceUrl, {
    force: false,
    ...(options.maxPages !== undefined ? { maxPages: options.maxPages } : {}),
    ...(options.fetchImpl !== undefined ? { fetchImpl: options.fetchImpl } : {}),
  }).finally(() => {
    backgroundRemoteRefreshes.delete(sourceUrl);
  });
  backgroundRemoteRefreshes.set(sourceUrl, pending);
  return pending;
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
      if (cached && cached.entries.length > 0) {
        const isStale = Date.now() - Date.parse(cached.fetchedAt) >= REMOTE_CACHE_TTL_MS;
        if (isStale) {
          void startBackgroundRemoteRefresh(source.url, {
            ...(options.maxPages !== undefined ? { maxPages: options.maxPages } : {}),
            ...(options.fetchImpl !== undefined ? { fetchImpl: options.fetchImpl } : {}),
          }).catch(() => undefined);
        }
        sources.push({
          sourceName: source.name,
          sourceKind: "remote",
          sourceKindValue: "remote" as const,
          sourceUrlOrPath: source.url,
          builtIn: source.builtIn === true,
          refreshedAt: cached.fetchedAt,
          ...(cached.totalPackages !== undefined ? { totalPackages: cached.totalPackages } : {}),
          ...(cached.totalPages !== undefined ? { totalPages: cached.totalPages } : {}),
          plugins: mapRemoteEntries(cached.entries, installed),
        });
        continue;
      }
      if (!options.fetchImpl) {
        try {
          const refreshPromise = startBackgroundRemoteRefresh(source.url, {
            ...(options.maxPages !== undefined ? { maxPages: options.maxPages } : {}),
          });
          const remote = await Promise.race([
            refreshPromise,
            new Promise<null>((resolve) => setTimeout(() => resolve(null), NON_FORCED_REMOTE_WAIT_MS)),
          ]);
          if (remote) {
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
          } else {
            sources.push({
              sourceName: source.name,
              sourceKind: source.kind,
              sourceKindValue: "remote" as const,
              sourceUrlOrPath: source.url,
              builtIn: source.builtIn === true,
              plugins: [],
            });
          }
          continue;
        } catch (error) {
          sources.push({
            sourceName: source.name,
            sourceKind: source.kind,
            sourceKindValue: "remote" as const,
            sourceUrlOrPath: source.url,
            builtIn: source.builtIn === true,
            plugins: [],
            error: error instanceof Error ? error.message : String(error),
          });
          continue;
        }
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
  if (type === "refresh") return marketplaceScan({ force: true });

  const sourceValue = String(action.sourceUrlOrPath ?? "").trim();
  const isRemote = /^https?:\/\//i.test(sourceValue);
  const configured = await marketplaceRead();
  const userPluginsRoot = pluginsDir();

  if (isRemote) {
    const registered = configured.sources.find((entry) => entry.kind === "remote" && entry.url === sourceValue);
    if (!registered) throw new Error("marketplace source is not registered");
    const rawRelPath = String(action.pluginRelativePath ?? "").trim();
    if (!rawRelPath) throw new Error("pluginRelativePath is required");
    const folderSlug = safeName(rawRelPath.split("/").pop() || rawRelPath);
    if (!folderSlug) throw new Error("invalid plugin name");
    const targetRoot = join(userPluginsRoot, folderSlug);

    if (type === "uninstall") {
      await removeManagedPackage(targetRoot);
      const sync = await syncProfileExtension(rawRelPath, false);
      return sync.synced ? { ok: true, ninsorAgentPriorityEnabled: false, capability: sync.capability } : { ok: true };
    }

    if (type === "install" || type === "update") {
      if (isOfficialMcpRegistryUrl(sourceValue)) {
        const staged = await stageOfficialMcpRegistryPlugin(sourceValue, rawRelPath);
        try {
          await installManagedPackage(staged.stagedDir, targetRoot, true);
        } finally {
          await rm(dirname(staged.stagedDir), { recursive: true, force: true }).catch(() => undefined);
        }
        return { ok: true, path: targetRoot, version: staged.version };
      }

      const remote = await marketplaceScanRemote(sourceValue, { force: false });
      const entry = remote.entries.find((item) => item.name === rawRelPath);
      if (!entry) throw new Error(`plugin not found in marketplace: ${rawRelPath}`);

      if (parseGitHubRepoSlug(sourceValue)) {
        const repoToClone = entry.repoUrl || sourceValue;
        const relInRepo = entry.tarball || entry.name;
        const staged = await stageGitPluginDirectory(repoToClone, relInRepo, entry.name);
        try {
          await installManagedPackage(staged.stagedDir, targetRoot, true);
        } finally {
          await rm(staged.cleanupRoot, { recursive: true, force: true }).catch(() => undefined);
        }
        return { ok: true, path: targetRoot, version: entry.version };
      }

      const tarballUrl = entry.tarball ?? await resolveNpmTarballUrl(entry.name, entry.version);
      const tmpDir = await downloadAndExtractTarball(tarballUrl);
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
        ...(sync.synced ? { ninsorAgentPriorityEnabled: true, capability: sync.capability } : {}),
      };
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
  const targetRoot = join(userPluginsRoot, pluginName);
  if (type === "install" || type === "update") {
    await installManagedPackage(sourceRoot, targetRoot, false);
    const sync = await syncProfileExtension(pluginName, true);
    return {
      ok: true,
      path: targetRoot,
      ...(sync.synced ? { ninsorAgentPriorityEnabled: true, capability: sync.capability } : {}),
    };
  }
  if (type === "uninstall") {
    await removeManagedPackage(targetRoot);
    const sync = await syncProfileExtension(pluginName, false);
    return sync.synced ? { ok: true, ninsorAgentPriorityEnabled: false, capability: sync.capability } : { ok: true };
  }
  throw new Error(`unsupported marketplace action: ${type}`);
}
