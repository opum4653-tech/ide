/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFile as defaultExecFile } from "node:child_process";
import { access, mkdir, mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import type { RemoteCatalogEntry } from "./marketplaceRemote";
import { assertResourcePath, safeName, writeJson } from "./shared";

export const OFFICIAL_MCP_REGISTRY_URL = "https://registry.modelcontextprotocol.io/v0.1/servers";
export const OFFICIAL_CLAUDE_MARKETPLACE_URL = "https://github.com/anthropics/claude-plugins-official";
export const OFFICIAL_ANTHROPIC_SKILLS_URL = "https://github.com/anthropics/skills";
export const OFFICIAL_OPENAI_PLUGINS_URL = "https://github.com/openai/plugins";
export const OFFICIAL_NPM_PI_REGISTRY_URL = "https://registry.npmjs.org/-/v1/search?text=keywords:pi-package&size=100";

const REQUEST_TIMEOUT_MS = 15_000;
const GIT_CLONE_TIMEOUT_MS = 45_000;

export interface OfficialMcpServerPackage {
  registryType?: string;
  identifier?: string;
  version?: string;
  transport?: { type?: string; url?: string };
  environmentVariables?: Array<{ name?: string; description?: string; isRequired?: boolean; isSecret?: boolean }>;
}

export interface OfficialMcpServerRemote {
  type?: string;
  url?: string;
  headers?: Array<{ name?: string; description?: string; isRequired?: boolean; isSecret?: boolean }>;
}

export interface OfficialMcpRegistryRecord {
  server: {
    name?: string;
    title?: string;
    description?: string;
    version?: string;
    icons?: Array<{ src?: string; mimeType?: string; sizes?: string[] }>;
    repository?: { url?: string };
    websiteUrl?: string;
    packages?: OfficialMcpServerPackage[];
    remotes?: OfficialMcpServerRemote[];
  };
}

export interface OfficialGitMarketplacePlugin {
  name?: string;
  description?: string;
  version?: string;
  category?: string;
  tags?: string[];
  author?: { name?: string } | string;
  homepage?: string;
  source?: string | { source?: string; url?: string; repo?: string; path?: string };
  interface?: { displayName?: string; shortDescription?: string; websiteURL?: string };
}

interface OfficialPluginManifest {
  version?: string;
  description?: string;
  homepage?: string;
  author?: string | { name?: string };
  keywords?: string[];
  interface?: { shortDescription?: string; longDescription?: string; websiteURL?: string };
}

export function isOfficialMcpRegistryUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.hostname === "registry.modelcontextprotocol.io";
  } catch {
    return false;
  }
}

export function isNpmSearchRegistryUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.hostname === "registry.npmjs.org" && u.pathname.includes("/-/v1/search");
  } catch {
    return false;
  }
}

export function deriveOfficialIconUrl(
  homepageOrRepo: string | undefined,
  explicitIcon?: string,
  fallbackRepoUrl?: string,
): string | undefined {
  if (explicitIcon && /^https:\/\//i.test(explicitIcon)) return explicitIcon;
  const ghPrimary = homepageOrRepo ? parseGitHubRepoSlug(homepageOrRepo) : undefined;
  if (ghPrimary) return `https://github.com/${ghPrimary.owner}.png?size=64`;
  const ghFallback = fallbackRepoUrl ? parseGitHubRepoSlug(fallbackRepoUrl) : undefined;
  if (ghFallback) return `https://github.com/${ghFallback.owner}.png?size=64`;
  if (!homepageOrRepo) return undefined;
  try {
    const u = new URL(homepageOrRepo);
    if (u.protocol === "https:" && u.hostname) {
      return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(u.hostname)}&sz=64`;
    }
  } catch {
    // ignore invalid URLs
  }
  return undefined;
}

export function deriveMcpRegistryFallbackUrl(serverName: string): string | undefined {
  const ns = serverName.split("/")[0]?.trim();
  if (!ns || !ns.includes(".")) return undefined;
  const parts = ns.split(".").filter(Boolean);
  if (parts.length >= 3 && parts[0] === "io" && parts[1] === "github") {
    return `https://github.com/${parts[2]}`;
  }
  if (parts.length === 3 && /^(sh|io|ai|dev|app|com|org|net|co|cloud)$/i.test(parts[2]!)) {
    return `https://${parts[1]}.${parts[2]}`;
  }
  if (parts.length >= 2) {
    return `https://${[...parts].reverse().join(".")}`;
  }
  return undefined;
}

function extractHttpsUrlFromText(text: string | undefined): string | undefined {
  if (!text) return undefined;
  const match = text.match(/https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s)\]]*)?/i);
  return match?.[0];
}

export function parseGitHubRepoSlug(url: string): { owner: string; repo: string } | undefined {
  try {
    const u = new URL(url.trim());
    if (u.hostname !== "github.com") return undefined;
    const parts = u.pathname.replace(/^\/+|\/+$/g, "").replace(/\.git$/i, "").split("/");
    if (parts.length < 2 || !parts[0] || !parts[1]) return undefined;
    return { owner: parts[0], repo: parts[1] };
  } catch {
    return undefined;
  }
}

export function deriveOfficialMcpConfig(server: OfficialMcpRegistryRecord["server"]): {
  serverKey: string;
  config: Record<string, unknown>;
  requiredEnv: string[];
} {
  const rawName = server.name ?? server.title ?? "mcp-server";
  const serverKey = safeName(rawName.split("/").pop() || rawName) || "mcp-server";
  const requiredEnv: string[] = [];

  const remote = server.remotes?.find((r) => typeof r.url === "string" && r.url.trim());
  if (remote?.url) {
    const headers: Record<string, string> = {};
    for (const h of remote.headers ?? []) {
      if (h.name && h.isRequired) {
        requiredEnv.push(h.name);
      }
    }
    return {
      serverKey,
      config: {
        url: remote.url.trim(),
        ...(remote.type ? { transport: remote.type } : {}),
        ...(Object.keys(headers).length > 0 ? { headers } : {}),
      },
      requiredEnv,
    };
  }

  const pkg = server.packages?.find((p) => typeof p.identifier === "string" && p.identifier.trim());
  if (pkg?.identifier) {
    const env: Record<string, string> = {};
    for (const v of pkg.environmentVariables ?? []) {
      if (v.name && v.isRequired) {
        requiredEnv.push(v.name);
        env[v.name] = `\${${v.name}}`;
      }
    }
    const registryType = (pkg.registryType ?? "npm").toLowerCase();
    let command = "npx";
    let args: string[] = ["-y", pkg.identifier];
    if (registryType === "pypi") {
      command = "uvx";
      args = [pkg.identifier];
    } else if (registryType === "oci" || registryType === "docker") {
      command = "docker";
      args = ["run", "-i", "--rm", pkg.identifier];
    } else if (registryType === "mcpb" || registryType === "nuget") {
      command = pkg.identifier;
      args = [];
    }
    return {
      serverKey,
      config: {
        command,
        args,
        ...(Object.keys(env).length > 0 ? { env } : {}),
      },
      requiredEnv,
    };
  }

  return {
    serverKey,
    config: {},
    requiredEnv,
  };
}

export async function fetchOfficialMcpRegistryCatalog(
  sourceUrl: string,
  fetchImpl: typeof fetch = fetch,
  maxPages = 3,
): Promise<RemoteCatalogEntry[]> {
  const entries = new Map<string, RemoteCatalogEntry>();
  let nextCursor: string | undefined;

  for (let page = 0; page < maxPages; page++) {
    const reqUrl = new URL(sourceUrl);
    if (!reqUrl.searchParams.has("limit")) reqUrl.searchParams.set("limit", "50");
    if (nextCursor) reqUrl.searchParams.set("cursor", nextCursor);

    const res = await fetchImpl(reqUrl.toString(), {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: { Accept: "application/json", "user-agent": "NinIDE-Marketplace/1.0" },
    });
    if (!res.ok) {
      throw new Error(`Official MCP Registry returned HTTP ${res.status}`);
    }
    const payload = (await res.json()) as {
      servers?: OfficialMcpRegistryRecord[];
      metadata?: { nextCursor?: string };
    };
    const items = Array.isArray(payload.servers) ? payload.servers : [];
    for (const item of items) {
      const s = item?.server;
      if (!s || typeof s.name !== "string" || !s.name.trim()) continue;
      if (entries.has(s.name)) continue;
      const derived = deriveOfficialMcpConfig(s);
      const hasTransport = Boolean(derived.config.url || derived.config.command);
      if (!hasTransport) continue;
      const tags = [
        "mcp",
        ...(s.remotes?.length ? ["remote"] : []),
        ...(s.packages?.map((p) => p.registryType).filter((t): t is string => Boolean(t)) ?? []),
        ...derived.requiredEnv.slice(0, 3),
      ];
      const explicitIcon = s.icons?.find((ic) => typeof ic?.src === "string" && /^https:\/\//i.test(ic.src))?.src;
      const homepage = s.repository?.url || s.websiteUrl;
      const iconUrl = deriveOfficialIconUrl(
        s.websiteUrl ?? deriveMcpRegistryFallbackUrl(s.name),
        explicitIcon,
        s.repository?.url,
      );
      entries.set(s.name, {
        name: s.name,
        version: s.version,
        description: s.description,
        homepage,
        ...(iconUrl ? { iconUrl } : {}),
        tags: [...new Set(tags)],
        type: "mcp",
        author: s.name.includes("/") ? s.name.split("/")[0] : undefined,
      });
    }
    nextCursor = payload.metadata?.nextCursor;
    if (!nextCursor) break;
  }

  return [...entries.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export async function stageOfficialMcpRegistryPlugin(
  sourceUrl: string,
  pluginId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ stagedDir: string; version?: string; displayName: string }> {
  const reqUrl = new URL(sourceUrl);
  const shortSearch = pluginId.split("/").pop() || pluginId;
  reqUrl.searchParams.set("search", shortSearch);
  reqUrl.searchParams.set("limit", "50");

  const res = await fetchImpl(reqUrl.toString(), {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers: { Accept: "application/json", "user-agent": "NinIDE-Marketplace/1.0" },
  });
  if (!res.ok) {
    throw new Error(`Official MCP Registry returned HTTP ${res.status}`);
  }
  const payload = (await res.json()) as { servers?: OfficialMcpRegistryRecord[] };
  const match = (payload.servers ?? []).find((item) => item.server?.name === pluginId);
  if (!match?.server) {
    throw new Error(`MCP server not found in Official MCP Registry: ${pluginId}`);
  }

  const derived = deriveOfficialMcpConfig(match.server);
  const tmpRoot = await mkdtemp(join(tmpdir(), "ninide-mcp-"));
  const stagedDir = join(tmpRoot, "package");
  await mkdir(stagedDir, { recursive: true });

  await writeJson(join(stagedDir, ".mcp.json"), {
    mcpServers: {
      [derived.serverKey]: derived.config,
    },
  });
  await writeJson(join(stagedDir, "package.json"), {
    name: pluginId,
    version: match.server.version ?? "1.0.0",
    description: match.server.description ?? "",
    homepage: match.server.repository?.url ?? match.server.websiteUrl ?? sourceUrl,
    keywords: ["mcp", ...derived.requiredEnv],
  });

  return {
    stagedDir,
    version: match.server.version,
    displayName: derived.serverKey,
  };
}

export function normalizeGitPluginSourcePath(
  source: OfficialGitMarketplacePlugin["source"],
  fallbackName: string,
): { relativePath: string; externalRepoUrl?: string } {
  if (typeof source === "string" && source.trim()) {
    const clean = source.trim().replace(/^\.\//, "");
    if (/^https?:\/\//i.test(clean)) {
      return { relativePath: safeName(fallbackName) || "plugin", externalRepoUrl: clean };
    }
    return { relativePath: clean };
  }
  if (source && typeof source === "object") {
    const url = typeof source.url === "string" ? source.url.trim() : undefined;
    const repo = typeof source.repo === "string" ? source.repo.trim() : undefined;
    const pathVal = typeof source.path === "string" ? source.path.trim().replace(/^\.\//, "") : "";
    const resolvedUrl = url || (repo ? `https://github.com/${repo.replace(/^\/+/, "")}` : undefined);
    return {
      relativePath: pathVal || safeName(fallbackName) || "plugin",
      ...(resolvedUrl ? { externalRepoUrl: resolvedUrl } : {}),
    };
  }
  return { relativePath: fallbackName };
}

export async function fetchOfficialGitMarketplaceCatalog(
  repoUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<RemoteCatalogEntry[]> {
  const gh = parseGitHubRepoSlug(repoUrl);
  if (!gh) {
    throw new Error(`Unsupported remote Git marketplace URL: ${repoUrl}`);
  }

  const manifestCandidates = [
    `https://raw.githubusercontent.com/${gh.owner}/${gh.repo}/HEAD/.claude-plugin/marketplace.json`,
    `https://raw.githubusercontent.com/${gh.owner}/${gh.repo}/HEAD/.agents/plugins/marketplace.json`,
    `https://raw.githubusercontent.com/${gh.owner}/${gh.repo}/HEAD/marketplace.json`,
  ];

  for (const candidateUrl of manifestCandidates) {
    const res = await fetchImpl(candidateUrl, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: { Accept: "application/json", "user-agent": "NinIDE-Marketplace/1.0" },
    }).catch(() => undefined);
    if (!res?.ok) continue;

    const parsed = (await res.json()) as {
      plugins?: OfficialGitMarketplacePlugin[];
    };
    if (!Array.isArray(parsed.plugins)) continue;

    const entries = parsed.plugins
      .filter((p): p is OfficialGitMarketplacePlugin & { name: string } => typeof p?.name === "string" && Boolean(p.name.trim()))
      .map((p) => {
        const srcInfo = normalizeGitPluginSourcePath(p.source, p.name);
        const author = typeof p.author === "string" ? p.author : p.author?.name;
        const homepage = typeof p.homepage === "string" ? p.homepage : `${repoUrl.replace(/\/+$/, "")}/tree/HEAD/${srcInfo.relativePath}`;
        const descUrl = !srcInfo.externalRepoUrl && homepage.includes(`/${gh.owner}/`)
          ? extractHttpsUrlFromText(p.description)
          : undefined;
        const iconUrl =
          deriveOfficialIconUrl(srcInfo.externalRepoUrl ?? descUrl ?? homepage, undefined, homepage) ??
          `https://github.com/${gh.owner}.png?size=64`;
        return {
          name: p.name.trim(),
          version: typeof p.version === "string" ? p.version : undefined,
          description: typeof p.description === "string" ? p.description : undefined,
          homepage,
          iconUrl,
          tags: [
            ...(typeof p.category === "string" && p.category ? [p.category] : []),
            ...(Array.isArray(p.tags) ? p.tags.filter((t): t is string => typeof t === "string") : []),
            "git-marketplace",
          ],
          repoUrl: srcInfo.externalRepoUrl ?? repoUrl,
          tarball: srcInfo.relativePath,
          type: "plugin",
          author,
        } satisfies RemoteCatalogEntry;
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    await enrichOfficialGitPluginMetadata(repoUrl, entries, fetchImpl);
    return entries;
  }

  // Fallback for skill repositories like anthropics/skills (skills/<name>/SKILL.md)
  const apiUrl = `https://api.github.com/repos/${gh.owner}/${gh.repo}/contents/skills`;
  const skillsRes = await fetchImpl(apiUrl, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers: { Accept: "application/vnd.github+json", "user-agent": "NinIDE-Marketplace/1.0" },
  });
  if (!skillsRes.ok) {
    throw new Error(`No marketplace.json or skills/ directory found in ${repoUrl} (HTTP ${skillsRes.status})`);
  }
  const items = (await skillsRes.json()) as Array<{ name?: string; type?: string; html_url?: string }>;
  return items
    .filter((item) => item.type === "dir" && typeof item.name === "string" && !item.name.startsWith("."))
    .map((item) => ({
      name: item.name!,
      description: `Official skill from ${gh.owner}/${gh.repo}`,
      homepage: item.html_url || `${repoUrl.replace(/\/+$/, "")}/tree/HEAD/skills/${item.name}`,
      iconUrl: `https://github.com/${gh.owner}.png?size=64`,
      tags: ["skill", gh.owner],
      repoUrl,
      tarball: `skills/${item.name}`,
      type: "skill",
      author: gh.owner,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function githubRawBase(repoUrl: string, subPath?: string): string | undefined {
  const gh = parseGitHubRepoSlug(repoUrl);
  if (!gh) return undefined;
  const clean = (subPath ?? "").replace(/^[/\\]+|[/\\]+$/g, "");
  const suffix = clean && clean !== "." ? `/${clean}` : "";
  return `https://raw.githubusercontent.com/${gh.owner}/${gh.repo}/HEAD${suffix}`;
}

async function fetchOfficialPluginManifest(
  baseUrl: string,
  fetchImpl: typeof fetch,
): Promise<OfficialPluginManifest | undefined> {
  for (const rel of [".codex-plugin/plugin.json", ".claude-plugin/plugin.json"]) {
    const res = await fetchImpl(`${baseUrl}/${rel}`, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: { Accept: "application/json", "user-agent": "NinIDE-Marketplace/1.0" },
    }).catch(() => undefined);
    if (!res?.ok) continue;
    const parsed = (await res.json().catch(() => undefined)) as OfficialPluginManifest | undefined;
    if (parsed && typeof parsed === "object") return parsed;
  }
  return undefined;
}

async function enrichOfficialGitPluginMetadata(
  repoUrl: string,
  entries: RemoteCatalogEntry[],
  fetchImpl: typeof fetch,
): Promise<void> {
  const targets = entries.filter((entry) => !entry.description);
  if (targets.length === 0) return;
  let cursor = 0;
  const runners = Array.from({ length: Math.min(8, targets.length) }, async () => {
    while (cursor < targets.length) {
      const index = cursor++;
      const entry = targets[index];
      if (!entry) continue;
      const candidates: string[] = [];
      if (entry.repoUrl && entry.repoUrl !== repoUrl) {
        const dirBase = entry.tarball ? githubRawBase(entry.repoUrl, entry.tarball) : undefined;
        const rootBase = githubRawBase(entry.repoUrl);
        if (dirBase) candidates.push(dirBase);
        if (rootBase && rootBase !== dirBase) candidates.push(rootBase);
      } else {
        const ownBase = githubRawBase(repoUrl, entry.tarball);
        if (ownBase) candidates.push(ownBase);
      }
      let manifest: OfficialPluginManifest | undefined;
      for (const base of candidates) {
        manifest = await fetchOfficialPluginManifest(base, fetchImpl);
        if (manifest) break;
      }
      if (!manifest) continue;
      entry.description =
        manifest.description || manifest.interface?.shortDescription || manifest.interface?.longDescription;
      if (!entry.version && typeof manifest.version === "string") entry.version = manifest.version;
      if (!entry.author) {
        entry.author = typeof manifest.author === "string" ? manifest.author : manifest.author?.name;
      }
      if (manifest.homepage || manifest.interface?.websiteURL) {
        entry.homepage = manifest.homepage || manifest.interface?.websiteURL;
      }
      if (Array.isArray(manifest.keywords) && manifest.keywords.length > 0) {
        entry.tags = [...new Set([...(entry.tags ?? []), ...manifest.keywords])];
      }
    }
  });
  await Promise.all(runners);
}

export async function fetchOfficialNpmNinsorCatalog(
  searchUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<RemoteCatalogEntry[]> {
  const res = await fetchImpl(searchUrl, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers: { Accept: "application/json", "user-agent": "NinIDE-Marketplace/1.0" },
  });
  if (!res.ok) {
    throw new Error(`npm registry search returned HTTP ${res.status}`);
  }
  const payload = (await res.json()) as {
    objects?: Array<{
      package?: {
        name?: string;
        version?: string;
        description?: string;
        keywords?: string[];
        links?: { homepage?: string; npm?: string; repository?: string };
        publisher?: { username?: string };
      };
    }>;
  };

  const entries: RemoteCatalogEntry[] = [];
  for (const obj of payload.objects ?? []) {
    const pkg = obj.package;
    if (!pkg?.name) continue;
    const homepage = pkg.links?.homepage || pkg.links?.repository || pkg.links?.npm;
    const iconUrl = deriveOfficialIconUrl(homepage, undefined, pkg.links?.repository);
    entries.push({
      name: pkg.name,
      version: pkg.version,
      description: pkg.description,
      homepage,
      ...(iconUrl ? { iconUrl } : {}),
      npmUrl: pkg.links?.npm,
      repoUrl: pkg.links?.repository,
      tags: Array.isArray(pkg.keywords) ? pkg.keywords : ["pi-package"],
      author: pkg.publisher?.username,
      type: "npm",
    });
  }
  return entries.sort((a, b) => a.name.localeCompare(b.name));
}

export async function resolveNpmTarballUrl(
  packageName: string,
  version: string | undefined,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const encoded = encodeURIComponent(packageName).replace(/^%40/i, "@");
  const url = version
    ? `https://registry.npmjs.org/${encoded}/${encodeURIComponent(version)}`
    : `https://registry.npmjs.org/${encoded}/latest`;
  const res = await fetchImpl(url, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers: { Accept: "application/json", "user-agent": "NinIDE-Marketplace/1.0" },
  });
  if (!res.ok) {
    throw new Error(`npm metadata lookup failed for ${packageName} (HTTP ${res.status})`);
  }
  const meta = (await res.json()) as { dist?: { tarball?: string } };
  if (!meta.dist?.tarball) {
    throw new Error(`npm package ${packageName} has no tarball URL`);
  }
  return meta.dist.tarball;
}

export async function stageGitPluginDirectory(
  repoUrl: string,
  relativePluginPath: string,
  pluginName: string,
  execImpl: typeof defaultExecFile = defaultExecFile,
): Promise<{ stagedDir: string; cleanupRoot: string }> {
  const tmpRoot = await mkdtemp(join(tmpdir(), "ninide-git-mkt-"));
  const cloneDir = join(tmpRoot, "repo");
  const cleanRel = relativePluginPath.replace(/^[/\\]+/, "").trim();

  await new Promise<void>((resolveClone, rejectClone) => {
    execImpl(
      "git",
      ["clone", "--depth", "1", repoUrl, cloneDir],
      { timeout: GIT_CLONE_TIMEOUT_MS },
      (err) => {
        if (err) rejectClone(err);
        else resolveClone();
      },
    );
  });

  // If cleanRel is a subdirectory (like "plugins/foo" or "skills/bar"), use it; if external single-plugin repo, use cloneDir
  let sourceDir = cloneDir;
  if (cleanRel && cleanRel !== "." && cleanRel !== safeName(pluginName)) {
    const candidate = await assertResourcePath(join(cloneDir, cleanRel), [cloneDir]).catch(() => undefined);
    if (candidate && (await stat(candidate).then((s) => s.isDirectory()).catch(() => false))) {
      sourceDir = candidate;
    }
  } else if (cleanRel) {
    const candidate = await assertResourcePath(join(cloneDir, cleanRel), [cloneDir]).catch(() => undefined);
    if (candidate && (await stat(candidate).then((s) => s.isDirectory()).catch(() => false))) {
      sourceDir = candidate;
    }
  }

  // If cloning a skill directory (SKILL.md at root of sourceDir), normalize into skills/<skillName>/SKILL.md inside a plugin folder
  const skillMdAtRoot = await access(join(sourceDir, "SKILL.md")).then(() => true).catch(() => false);
  const hasPkg = await access(join(sourceDir, "package.json")).then(() => true).catch(() => false);
  const hasClaudePlugin = await access(join(sourceDir, ".claude-plugin", "plugin.json")).then(() => true).catch(() => false);
  const hasCodexPlugin = await access(join(sourceDir, ".codex-plugin", "plugin.json")).then(() => true).catch(() => false);

  if (skillMdAtRoot && !hasPkg && !hasClaudePlugin && !hasCodexPlugin) {
    const wrapped = join(tmpRoot, "wrapped-plugin");
    const skillName = safeName(basename(sourceDir)) || safeName(pluginName) || "skill";
    const destSkill = join(wrapped, "skills", skillName);
    await mkdir(destSkill, { recursive: true });
    const { cp } = await import("node:fs/promises");
    await cp(sourceDir, destSkill, { recursive: true, dereference: false });
    await writeJson(join(wrapped, "package.json"), {
      name: pluginName,
      version: "1.0.0",
      description: `Skill plugin installed from ${repoUrl}`,
      homepage: repoUrl,
    });
    return { stagedDir: wrapped, cleanupRoot: tmpRoot };
  }

  // Ensure plugin directory isn't leaving .git metadata inside ~/.ninsor/plugins
  await rm(join(sourceDir, ".git"), { recursive: true, force: true }).catch(() => undefined);
  return { stagedDir: resolve(sourceDir), cleanupRoot: tmpRoot };
}
