 











import { cp, lstat, mkdtemp, readFile, readdir, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { execFile as defaultExecFile } from "node:child_process";
import { isAbsolute, join, resolve } from "node:path";
import {
  ensureNinIDEProfile,
  parseHookConfig,
  readNinIDEProfile,
  updateProfileExtensions,
} from "@ninide/plugin-host";
 





async function findCompatibilityAdapterForPackageName(pluginName: string) {
  const mod = await import("../pi-extensions");
  return mod.findCompatibilityAdapterForPackageName(pluginName);
}
import { verifyMarketplacePackage } from "./marketplace-trust";
import {
  agentHome,
  agentRoot,
  assertResourcePath,
  readJson,
  safeName,
  within,
  workspaceRoot,
  writeJson,
} from "./shared";

const MARKETPLACE_MANAGED_FILE = ".ninide-marketplace-managed.json";
const MARKETPLACE_INDEX_FILE = "marketplace-installed.json";

interface ManagedMarketplaceIndex { version: 1; plugins: Record<string, { path: string; source: string; installedAt: string }> }

async function readManagedIndex(): Promise<ManagedMarketplaceIndex> {
  return readJson<ManagedMarketplaceIndex>(join(agentRoot(), MARKETPLACE_INDEX_FILE), { version: 1, plugins: {} });
}

async function writeManagedIndex(index: ManagedMarketplaceIndex): Promise<void> {
  await writeJson(join(agentRoot(), MARKETPLACE_INDEX_FILE), index, 0o600);
}


async function installManagedPackage(sourceRoot: string, targetRoot: string, remote: boolean): Promise<void> {
  const pluginsRoot = join(agentRoot(), "plugins");
  await stat(pluginsRoot).catch(async () => { await (await import("node:fs/promises")).mkdir(pluginsRoot, { recursive: true }); });
  const targetParent = await realpath(pluginsRoot);
  const target = within(targetParent, targetRoot);
  const targetInfo = await lstat(target).catch(() => undefined);
  if (targetInfo?.isSymbolicLink()) throw new Error("refusing to replace symlinked marketplace target");
  const staging = await mkdtemp(join(targetParent, ".ninide-marketplace-staging-"));
  const stagedPackage = join(staging, "package");
  const backup = `${target}.ninide-backup-${process.pid}-${Date.now()}`;
  let movedOld = false;
  let installedNew = false;
  try {
    await cp(sourceRoot, stagedPackage, { recursive: true, force: false, errorOnExist: true });
    const verification = await verifyMarketplacePackage(stagedPackage, remote);
    if (!verification.verified) throw new Error(`marketplace package rejected: ${verification.reason}`);
    await writeJson(join(stagedPackage, MARKETPLACE_MANAGED_FILE), { version: 1, source: "marketplace", keyId: verification.keyId ?? null });
    if (targetInfo) { await rename(target, backup); movedOld = true; }
    await rename(stagedPackage, target);
    installedNew = true;
    const index = await readManagedIndex();
    index.plugins[resolve(target)] = { path: resolve(target), source: "marketplace", installedAt: new Date().toISOString() };
    try {
      await writeManagedIndex(index);
    } catch (error) {
      await rm(target, { recursive: true, force: true }).catch(() => undefined);
      if (movedOld) await rename(backup, target).catch(() => undefined);
      throw error;
    }
  } catch (error) {
    if (installedNew) await rm(target, { recursive: true, force: true }).catch(() => undefined);
    if (movedOld) await rename(backup, target).catch(() => undefined);
    throw error;
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(() => undefined);
    if (movedOld && await lstat(backup).then(() => true).catch(() => false)) await rm(backup, { recursive: true, force: true });
  }
}

async function removeManagedPackage(targetRoot: string): Promise<boolean> {
  const pluginsRoot = await realpath(join(agentRoot(), "plugins"));
  const target = within(pluginsRoot, targetRoot);
  const info = await lstat(target).catch(() => undefined);
  if (!info) return false;
  if (info.isSymbolicLink() || !info.isDirectory()) throw new Error("refusing to remove unmanaged marketplace target");
  const marker = join(target, MARKETPLACE_MANAGED_FILE);
  const markerInfo = await lstat(marker).catch(() => undefined);
  if (!markerInfo?.isFile() || markerInfo.isSymbolicLink()) throw new Error("marketplace target is not managed by NinIDE");
  const index = await readManagedIndex();
  delete index.plugins[resolve(target)];
  await writeManagedIndex(index);
  await rm(target, { recursive: true, force: false });
  return true;
}

type MarketplaceSource =
  | { name: string; kind: "local"; path: string; builtIn?: boolean }
  | { name: string; kind: "remote"; url: string; builtIn?: boolean };

 





const BUILTIN_MARKETPLACE_SOURCES: MarketplaceSource[] = [
  { name: "pi.dev", kind: "remote", url: "https://pi.dev/packages", builtIn: true },
];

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

export interface PiDevPackagePage {
   
  pageNumber: number;
   
  totalPackages?: number;
   
  totalPages?: number;
   
  packages: RemoteCatalogEntry[];
}

export interface MarketplaceMcpServer {
  name: string;
  config: Record<string, unknown>;
  plugin: PluginRecord;
}

type McpConfig = { mcpServers?: Record<string, Record<string, unknown>> } & Record<string, unknown>;

interface RemoteCatalogEntry {
  name: string;
  version?: string;
  description?: string;
  homepage?: string;
  tags?: string[];
  tarball?: string;
  repoUrl?: string;
   
  npmUrl?: string;
   
  repoHomepage?: string;
   

  downloads?: string;
   
  updatedRelative?: string;
   
  author?: string;
   
  type?: string;
   

  sourcePage?: number;
}

interface RemoteCatalogCache {
  sourceUrl: string;
  fetchedAt: string;
  entries: RemoteCatalogEntry[];
   
  totalPackages?: number;
   
  totalPages?: number;
}

 




const REMOTE_CACHE_TTL_MS = 60 * 60 * 1000;
const REMOTE_REQUEST_TIMEOUT_MS = 12_000;

 


const REMOTE_PAGE_FETCH_CONCURRENCY = 4;

 

const REMOTE_CARDS_PER_PAGE = 50;

async function readRemoteCache(sourceUrl: string): Promise<RemoteCatalogCache | undefined> {
  const file = join(agentRoot(), "marketplace-cache.json");
  const stored = await readJson<{ caches?: RemoteCatalogCache[] }>(file, {});
  return stored.caches?.find((entry) => entry.sourceUrl === sourceUrl);
}

async function writeRemoteCache(
  sourceUrl: string,
  entries: RemoteCatalogEntry[],
  totals: { totalPackages?: number; totalPages?: number } = {},
): Promise<void> {
  const file = join(agentRoot(), "marketplace-cache.json");
  const stored = await readJson<{ caches?: RemoteCatalogCache[] }>(file, {});
  const caches = (stored.caches ?? []).filter((entry) => entry.sourceUrl !== sourceUrl);
  caches.push({
    sourceUrl,
    fetchedAt: new Date().toISOString(),
    entries,
    ...(totals.totalPackages !== undefined ? { totalPackages: totals.totalPackages } : {}),
    ...(totals.totalPages !== undefined ? { totalPages: totals.totalPages } : {}),
  });
  await writeJson(file, { caches });
}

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
      } catch {
         
      }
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
      try { value = JSON.parse(await readFile(resolve(root, declaration), "utf8")) as unknown; } catch { }
    }
    summaries.push(parseHookConfig(value));
  }
  const points = [...new Set(summaries.flatMap((summary) => Object.keys(summary.config.events)))];
  const diagnostics = summaries.flatMap((summary) => summary.diagnostics);
  const count = summaries.reduce((total, summary) => total + Object.values(summary.config.events).flatMap((groups) => groups ?? []).reduce((groupTotal, group) => groupTotal + group.hooks.length, 0), 0);
  return { count, points, diagnostics };
}

async function scanPluginRoot(root: string, scope: "user" | "project"): Promise<PluginRecord[]> {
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

export async function marketplaceRead(): Promise<{ sources: MarketplaceSource[] }> {
  const stored = await readJson<{ sources?: MarketplaceSource[] }>(join(agentRoot(), "marketplaces.json"), {});
  const storedSources = Array.isArray(stored.sources) ? stored.sources : [];
   
   
   
  const merged: MarketplaceSource[] = [...storedSources];
  for (const builtin of BUILTIN_MARKETPLACE_SOURCES) {
    if (!merged.some((entry) => entry.kind === "remote" && entry.kind === "remote" && builtin.kind === "remote" && entry.url === builtin.url)) {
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
  const isRemote = /^https?:\/\//i.test(trimmed);
  if (isRemote) {
     
     
     
     
     
    throw new Error(`remote marketplace sources are not supported: ${trimmed}`);
  }
  const absolute = await realpath(resolve(trimmed));
  if (!(await stat(absolute)).isDirectory()) throw new Error("marketplace source must be a directory");
  const current = await marketplaceRead();
  if (!current.sources.some((source) => source.kind === "local" && source.path === absolute)) {
    current.sources.push({ name: absolute.split("/").pop() ?? absolute, kind: "local", path: absolute });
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
          plugins: cached.entries.map((entry) => {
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
          }),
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
        plugins: remote.entries.map((entry) => {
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
        }),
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
        plugins: (cached?.entries ?? []).map((entry) => {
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
        }),
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return { sources };
}

 




















export async function marketplaceScanRemote(
  sourceUrl: string,
  options: { force?: boolean; fetchImpl?: typeof fetch; maxPages?: number } = {},
): Promise<{ entries: RemoteCatalogEntry[]; refreshedAt: string; totalPackages?: number; totalPages?: number }> {
  if (!options.force) {
    const cached = await readRemoteCache(sourceUrl);
    if (cached && Date.now() - Date.parse(cached.fetchedAt) < REMOTE_CACHE_TTL_MS) {
      return {
        entries: cached.entries,
        refreshedAt: cached.fetchedAt,
        ...(cached.totalPackages !== undefined ? { totalPackages: cached.totalPackages } : {}),
        ...(cached.totalPages !== undefined ? { totalPages: cached.totalPages } : {}),
      };
    }
  }
  const fetchImpl = options.fetchImpl ?? fetch;
   
   
  const firstPage = await fetchRemoteCatalogPage(sourceUrl, 1, fetchImpl);
  if (firstPage === undefined) {
     
     
     
     
     
    if (options.force) {
      await writeRemoteCache(sourceUrl, []);
      return { entries: [], refreshedAt: new Date().toISOString() };
    }
    return { entries: [], refreshedAt: new Date(0).toISOString() };
  }
  let aggregate: { entries: RemoteCatalogEntry[]; totalPackages?: number; totalPages?: number };
  if (looksLikeFullPiDevHtml(firstPage.html)) {
     
     
     
    aggregate = await aggregateFromFirstHtml(firstPage.html, sourceUrl, fetchImpl, { maxPages: options.maxPages });
  } else {
     
     
     
    const names = parsePiDevPackageNames(firstPage.html);
    const legacyEntries: RemoteCatalogEntry[] = [];
    await Promise.all(names.map(async (name) => {
      try {
        const meta = await fetchNpmMetadata(name, fetchImpl);
        if (meta) legacyEntries.push(meta);
      } catch {   }
    }));
    aggregate = { entries: legacyEntries };
  }
  aggregate.entries.sort((a, b) => a.name.localeCompare(b.name));
  const refreshedAt = new Date().toISOString();
   
   
  await writeRemoteCache(sourceUrl, aggregate.entries, {
    ...(aggregate.totalPackages !== undefined ? { totalPackages: aggregate.totalPackages } : {}),
    ...(aggregate.totalPages !== undefined ? { totalPages: aggregate.totalPages } : {}),
  });
  const stored = await readRemoteCache(sourceUrl);
  const cachedRefreshedAt = stored?.fetchedAt ?? refreshedAt;
  return {
    entries: aggregate.entries,
    refreshedAt: cachedRefreshedAt,
    ...(aggregate.totalPackages !== undefined ? { totalPackages: aggregate.totalPackages } : {}),
    ...(aggregate.totalPages !== undefined ? { totalPages: aggregate.totalPages } : {}),
  };
}

 


export function looksLikeFullPiDevHtml(html: string): boolean {
  return /<span class="packages-count"/.test(html);
}

 



export async function aggregateFromFirstHtml(
  firstHtml: string,
  sourceUrl: string,
  fetchImpl: typeof fetch,
  options: { maxPages?: number } = {},
): Promise<{ entries: RemoteCatalogEntry[]; totalPackages?: number; totalPages?: number }> {
  const indexes: PiDevPackagePage[] = [];
  const first = parsePiDevPackagesFromHtml(firstHtml, 1);
  indexes.push(first);
  const totalPages = first.totalPages;
  const targetPages = computeTargetPages(first.totalPackages, totalPages, options.maxPages);
  if (targetPages.length > 0) {
    await mapWithConcurrency(targetPages, REMOTE_PAGE_FETCH_CONCURRENCY, async (pageNumber) => {
      const pageHtml = await fetchRemoteCatalogPage(sourceUrl, pageNumber, fetchImpl);
      if (pageHtml === undefined) return;
      indexes.push(parsePiDevPackagesFromHtml(pageHtml.html, pageNumber));
    });
  }
  const merged = new Map<string, RemoteCatalogEntry>();
  for (const page of indexes) {
    for (const entry of page.packages) {
       
       
      if (!merged.has(entry.name)) merged.set(entry.name, { ...entry });
    }
  }
  return {
    entries: [...merged.values()],
    ...(first.totalPackages !== undefined ? { totalPackages: first.totalPackages } : {}),
    ...(totalPages !== undefined ? { totalPages } : {}),
  };
}

 



export async function fetchAndAggregateRemoteCatalog(
  sourceUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ entries: RemoteCatalogEntry[]; totalPackages?: number; totalPages?: number }> {
  const firstHtml = await fetchRemoteCatalogPage(sourceUrl, 1, fetchImpl);
  if (firstHtml === undefined) {
    return { entries: [] };
  }
  return aggregateFromFirstHtml(firstHtml.html, sourceUrl, fetchImpl);
}

function computeTargetPages(totalPackages: number | undefined, totalPages: number | undefined, maxPages?: number): number[] {
  const cap = (value: number): number => (maxPages && maxPages > 0 ? Math.min(value, maxPages) : value);
  if (totalPages !== undefined && totalPages > 1) {
    return Array.from({ length: cap(totalPages) - 1 }, (_, i) => i + 2);
  }
  if (totalPackages !== undefined) {
     
     
    const pages = Math.min(2000, Math.max(1, Math.ceil(totalPackages / REMOTE_CARDS_PER_PAGE)));
    if (pages <= 1) return [];
    return Array.from({ length: cap(pages) - 1 }, (_, i) => i + 2);
  }
  return [];
}

async function fetchRemoteCatalogPage(
  sourceUrl: string,
  pageNumber: number,
  fetchImpl: typeof fetch,
): Promise<{ html: string } | undefined> {
  const pageUrl = pageNumber <= 1
    ? sourceUrl
    : joinPageUrl(sourceUrl, pageNumber);
  try {
    const response = await fetchImpl(pageUrl, {
      signal: AbortSignal.timeout(REMOTE_REQUEST_TIMEOUT_MS),
      headers: { "user-agent": "ninide-marketplace/1.0 (+https://pi.dev)" },
    });
    if (!response.ok) {
       
       
       
      console.warn(`[ninide-marketplace] remote page ${pageNumber} HTTP ${response.status}`);
      return undefined;
    }
    return { html: await response.text() };
  } catch (error) {
    console.warn(`[ninide-marketplace] remote page ${pageNumber} fetch failed`, error);
    return undefined;
  }
}

 


function joinPageUrl(sourceUrl: string, pageNumber: number): string {
  const url = new URL(sourceUrl);
  if (pageNumber <= 1) {
    url.searchParams.delete("page");
  } else {
    url.searchParams.set("page", String(pageNumber));
  }
  return url.toString();
}

async function mapWithConcurrency<T, R>(items: readonly T[], limit: number, worker: (item: T, index: number) => Promise<R>): Promise<R[]> {
  if (items.length === 0) return [];
  const results: R[] = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) return;
      results[index] = await worker(items[index]!, index);
    }
  });
  await Promise.all(runners);
  return results;
}

 







export function parsePiDevPackagesFromHtml(html: string, pageNumber: number = 1): PiDevPackagePage {
  const totalPackages = parsePackagesCount(html);
  const totalPages = parseLastPaginationPage(html);
  const cardRegex = /<div class="packages-card-body">([\s\S]*?)<\/div>\s*(?=<div class="packages-card-body"|<\/div>\s*<\/main|<\/body>)/g;
  const packages: RemoteCatalogEntry[] = [];
  let cardMatch: RegExpExecArray | null;
  while ((cardMatch = cardRegex.exec(html)) !== null) {
    const body = cardMatch[1] ?? "";
    const pathMatch = /data-package-path="\/packages\/([^"]+)"/.exec(body);
    if (!pathMatch) continue;
    const name = decodePiPathComponent(pathMatch[1] ?? "");
    if (!name) continue;
    packages.push({
      name,
      description: readTextAfterClass(body, "packages-desc") ?? undefined,
      author: readFirstMetaSpan(body),
      downloads: readMetaSpan(body, 1),
      updatedRelative: readMetaSpan(body, 2),
      type: readBadgeType(body),
      npmUrl: readLinkByLabel(body, "npm") ?? undefined,
      repoUrl: readLinkByLabel(body, "repo") ?? undefined,
      repoHomepage: readLinkByLabel(body, "report") ?? undefined,
      ...(pageNumber ? { sourcePage: pageNumber } : {}),
    });
  }
  const result: PiDevPackagePage = {
    pageNumber,
    packages,
    ...(totalPackages !== undefined ? { totalPackages } : {}),
    ...(totalPages !== undefined ? { totalPages } : {}),
  };
  return result;
}

 

function decodePiPathComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

 

function parsePackagesCount(html: string): number | undefined {
  const match = /<span class="packages-count"[^>]*>\s*[\d,]+\s*-\s*[\d,]+\s*\/\s*([\d,]+)/.exec(html);
  if (!match) return undefined;
  const raw = (match[1] ?? "").replace(/,/g, "");
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

 
function parseLastPaginationPage(html: string): number | undefined {
   
   
   
  const anchorRegex = /<a class="pagination-page[^"]*"[^>]*>\s*(\d+)\s*<\/a>/g;
  const spanRegex = /<span class="pagination-page[^"]*"[^>]*>\s*(\d+)\s*<\/span>/g;
  const matches = [...html.matchAll(anchorRegex), ...html.matchAll(spanRegex)];
  if (matches.length === 0) return undefined;
  let max = 0;
  for (const m of matches) {
    const value = Number.parseInt(m[1] ?? "0", 10);
    if (Number.isFinite(value) && value > max) max = value;
  }
  return max > 0 ? max : undefined;
}

 
function readTextAfterClass(html: string, className: string): string | undefined {
  const re = new RegExp(`<[^>]+class="[^"]*${className}[^"]*"[^>]*>([\\s\\S]*?)<\\/[^>]+>`);
  const match = re.exec(html);
  if (!match) return undefined;
  return stripTags(match[1] ?? "").trim();
}

function readFirstMetaSpan(html: string): string | undefined {
  const block = /<div class="packages-meta"[^>]*>([\s\S]*?)<\/div>/.exec(html);
  if (!block) return undefined;
  const spans = [...(block[1] ?? "").matchAll(/<span[^>]*>([\s\S]*?)<\/span>/g)].map((m) => stripTags(m[1] ?? "").trim());
  return spans[0];
}

function readMetaSpan(html: string, index: number): string | undefined {
  const block = /<div class="packages-meta"[^>]*>([\s\S]*?)<\/div>/.exec(html);
  if (!block) return undefined;
  const spans = [...(block[1] ?? "").matchAll(/<span[^>]*>([\s\S]*?)<\/span>/g)].map((m) => stripTags(m[1] ?? "").trim());
  return spans[index];
}

function readBadgeType(html: string): string | undefined {
  const match = /class="meta-chip packages-badge" data-type="([^"]+)"/.exec(html);
  return match?.[1];
}

function readLinkByLabel(html: string, label: string): string | null | undefined {
   
   
   
  const anchorRegex = /<a [^>]*href="([^"]+)"[^>]*>[\s\S]*?<\/a>/g;
  const target = label.toLowerCase();
  let match: RegExpExecArray | null;
  while ((match = anchorRegex.exec(html)) !== null) {
    const href = match[1] ?? "";
     
     
    const tail = match[0].toLowerCase().split("</a>")[0] ?? "";
    if (tail.includes(target)) return href;
  }
  return undefined;
}

function stripTags(value: string): string {
  return value.replace(/<[^>]+>/g, "");
}

 


export function parsePiDevPackageNames(html: string): string[] {
  const seen = new Set<string>();
  const re = /href="\/packages\/([^"?#]+)(?:[?"#][^"]*)?"/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html)) !== null) {
    const raw = decodeURIComponent(match[1] ?? "");
    if (!raw) continue;
    seen.add(raw);
  }
  return [...seen];
}

 


async function fetchNpmMetadata(
  pkgName: string,
  fetchImpl: typeof fetch,
): Promise<RemoteCatalogEntry | undefined> {
  const url = `https://registry.npmjs.org/${encodeURIComponent(pkgName).replace(/^%40/, "@")}`;
  const response = await fetchImpl(url, {
    signal: AbortSignal.timeout(REMOTE_REQUEST_TIMEOUT_MS),
    headers: { accept: "application/json", "user-agent": "ninide-marketplace/1.0" },
  });
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error(`npm registry responded with HTTP ${response.status}`);
  const meta = (await response.json()) as {
    name?: string;
    description?: string;
    homepage?: string;
    repository?: { url?: string } | string;
    keywords?: string[];
    "dist-tags"?: { latest?: string };
    versions?: Record<string, { dist?: { tarball?: string } }>;
  };
  const latest = meta["dist-tags"]?.latest;
  const versionData = latest && meta.versions ? meta.versions[latest] : undefined;
  const tarball = versionData?.dist?.tarball;
  const repoUrl = typeof meta.repository === "string" ? meta.repository : meta.repository?.url;
  return {
    name: meta.name ?? pkgName,
    version: latest,
    description: meta.description,
    homepage: meta.homepage,
    tags: Array.isArray(meta.keywords) ? meta.keywords.slice(0, 8) : undefined,
    tarball,
    repoUrl,
  };
}

 

























async function syncProfileExtension(
  pluginName: string,
  present: boolean,
): Promise<{ synced: boolean; capability?: string; owner?: string }> {
  try {
    const adapter = await findCompatibilityAdapterForPackageName(pluginName);
    if (!adapter) return { synced: false };
     
     
     
    const ensured = await ensureNinIDEProfile({ home: agentHome(), profileName: "desktop" });
    const profile = await readNinIDEProfile({ profileDir: ensured.dir });
    await updateProfileExtensions(
      profile,
      { id: pluginName, source: pluginName, enabled: true, passthrough: present },
      present,
    );
    return { synced: true, capability: adapter.capability, owner: adapter.owner };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.warn(`[marketplace] syncProfileExtension(${pluginName}, present=${present}) failed: ${message}`);
    return { synced: false };
  }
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
  const pluginName = safeName(sourceRoot.split("/").pop() ?? "plugin");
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

 






async function downloadAndExtractTarball(
  tarballUrl: string,
  fetchImpl: typeof fetch = fetch,
  execImpl: typeof defaultExecFile = defaultExecFile,
): Promise<string> {
  const response = await fetchImpl(tarballUrl, {
    signal: AbortSignal.timeout(REMOTE_REQUEST_TIMEOUT_MS),
    headers: { "user-agent": "ninide-marketplace/1.0" },
  });
  if (!response.ok) throw new Error(`tarball responded with HTTP ${response.status}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  const tmpRoot = await mkdtemp(join(tmpdir(), "ninide-mkt-"));
  const tarPath = join(tmpRoot, "package.tgz");
  await writeFile(tarPath, buffer);
   
   
  const extracted = join(tmpRoot, "package");
  await new Promise<void>((resolveExt, rejectExt) => {
    execImpl("tar", ["-xzf", tarPath, "-C", tmpRoot], (error) => {
      if (error) rejectExt(error); else resolveExt();
    });
  });
  return extracted;
}
