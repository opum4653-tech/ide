/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { join } from "node:path";
import { agentRoot, readJson, writeJson } from "./shared";
import {
  fetchOfficialGitMarketplaceCatalog,
  fetchOfficialMcpRegistryCatalog,
  fetchOfficialNpmNinsorCatalog,
  isNpmSearchRegistryUrl,
  isOfficialMcpRegistryUrl,
  parseGitHubRepoSlug,
} from "./marketplaceOfficial";

export interface RemoteCatalogEntry {
  name: string;
  version?: string;
  description?: string;
  homepage?: string;
  iconUrl?: string;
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

export interface NinsorAgentDevPackagePage {
  pageNumber: number;
  totalPackages?: number;
  totalPages?: number;
  packages: RemoteCatalogEntry[];
}

export interface RemoteCatalogCache {
  sourceUrl: string;
  fetchedAt: string;
  schemaVersion?: number;
  entries: RemoteCatalogEntry[];
  totalPackages?: number;
  totalPages?: number;
}

export const REMOTE_CACHE_TTL_MS = 60 * 60 * 1000;
const REMOTE_CACHE_SCHEMA_VERSION = 3;
const REMOTE_REQUEST_TIMEOUT_MS = 12_000;
const REMOTE_PAGE_FETCH_CONCURRENCY = 4;
const REMOTE_CARDS_PER_PAGE = 50;

export async function readRemoteCache(sourceUrl: string): Promise<RemoteCatalogCache | undefined> {
  const file = join(agentRoot(), "marketplace-cache.json");
  const stored = await readJson<{ caches?: RemoteCatalogCache[] }>(file, {});
  const hit = stored.caches?.find((entry) => entry.sourceUrl === sourceUrl);
  if (!hit || hit.schemaVersion !== REMOTE_CACHE_SCHEMA_VERSION) return undefined;
  return hit;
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
    schemaVersion: REMOTE_CACHE_SCHEMA_VERSION,
    entries,
    ...(totals.totalPackages !== undefined ? { totalPackages: totals.totalPackages } : {}),
    ...(totals.totalPages !== undefined ? { totalPages: totals.totalPages } : {}),
  });
  await writeJson(file, { caches });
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

  if (isOfficialMcpRegistryUrl(sourceUrl)) {
    const entries = await fetchOfficialMcpRegistryCatalog(sourceUrl, fetchImpl, options.maxPages ?? 3);
    const refreshedAt = new Date().toISOString();
    await writeRemoteCache(sourceUrl, entries, { totalPackages: entries.length });
    const stored = await readRemoteCache(sourceUrl);
    return { entries, refreshedAt: stored?.fetchedAt ?? refreshedAt, totalPackages: entries.length };
  }

  if (isNpmSearchRegistryUrl(sourceUrl)) {
    const entries = await fetchOfficialNpmNinsorCatalog(sourceUrl, fetchImpl);
    const refreshedAt = new Date().toISOString();
    await writeRemoteCache(sourceUrl, entries, { totalPackages: entries.length });
    const stored = await readRemoteCache(sourceUrl);
    return { entries, refreshedAt: stored?.fetchedAt ?? refreshedAt, totalPackages: entries.length };
  }

  if (parseGitHubRepoSlug(sourceUrl)) {
    const entries = await fetchOfficialGitMarketplaceCatalog(sourceUrl, fetchImpl);
    const refreshedAt = new Date().toISOString();
    await writeRemoteCache(sourceUrl, entries, { totalPackages: entries.length });
    const stored = await readRemoteCache(sourceUrl);
    return { entries, refreshedAt: stored?.fetchedAt ?? refreshedAt, totalPackages: entries.length };
  }

  const firstPage = await fetchRemoteCatalogPage(sourceUrl, 1, fetchImpl);
  if (firstPage === undefined) {
    if (options.force) {
      await writeRemoteCache(sourceUrl, []);
      return { entries: [], refreshedAt: new Date().toISOString() };
    }
    return { entries: [], refreshedAt: new Date(0).toISOString() };
  }
  let aggregate: { entries: RemoteCatalogEntry[]; totalPackages?: number; totalPages?: number };
  if (looksLikeFullNinsorDevHtml(firstPage.html)) {
    aggregate = await aggregateFromFirstHtml(firstPage.html, sourceUrl, fetchImpl, { maxPages: options.maxPages });
  } else {
    const names = parseNinsorDevPackageNames(firstPage.html);
    const legacyEntries: RemoteCatalogEntry[] = [];
    await Promise.all(names.map(async (name) => {
      try {
        const meta = await fetchNpmMetadata(name, fetchImpl);
        if (meta) legacyEntries.push(meta);
      } catch { /* ignore per-package errors */ }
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

export function looksLikeFullNinsorDevHtml(html: string): boolean {
  return /<span class="packages-count"/.test(html);
}

export async function aggregateFromFirstHtml(
  firstHtml: string,
  sourceUrl: string,
  fetchImpl: typeof fetch,
  options: { maxPages?: number } = {},
): Promise<{ entries: RemoteCatalogEntry[]; totalPackages?: number; totalPages?: number }> {
  const indexes: NinsorAgentDevPackagePage[] = [];
  const first = parseNinsorDevPackagesFromHtml(firstHtml, 1);
  indexes.push(first);
  const totalPages = first.totalPages;
  const targetPages = computeTargetPages(first.totalPackages, totalPages, options.maxPages);
  if (targetPages.length > 0) {
    await mapWithConcurrency(targetPages, REMOTE_PAGE_FETCH_CONCURRENCY, async (pageNumber) => {
      const pageHtml = await fetchRemoteCatalogPage(sourceUrl, pageNumber, fetchImpl);
      if (pageHtml === undefined) return;
      indexes.push(parseNinsorDevPackagesFromHtml(pageHtml.html, pageNumber));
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
  if (firstHtml === undefined) return { entries: [] };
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
  const pageUrl = pageNumber <= 1 ? sourceUrl : joinPageUrl(sourceUrl, pageNumber);
  try {
    const response = await fetchImpl(pageUrl, {
      signal: AbortSignal.timeout(REMOTE_REQUEST_TIMEOUT_MS),
      headers: { "user-agent": "app-marketplace/1.0 (+https://pi.dev)" },
    });
    if (!response.ok) {
      console.warn(`[app-marketplace] remote page ${pageNumber} HTTP ${response.status}`);
      return undefined;
    }
    return { html: await response.text() };
  } catch (error) {
    console.warn(`[app-marketplace] remote page ${pageNumber} fetch failed`, error);
    return undefined;
  }
}

function joinPageUrl(sourceUrl: string, pageNumber: number): string {
  const url = new URL(sourceUrl);
  if (pageNumber <= 1) url.searchParams.delete("page");
  else url.searchParams.set("page", String(pageNumber));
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

export function parseNinsorDevPackagesFromHtml(html: string, pageNumber: number = 1): NinsorAgentDevPackagePage {
  const totalPackages = parsePackagesCount(html);
  const totalPages = parseLastPaginationPage(html);
  const cardRegex = /<div class="packages-card-body">([\s\S]*?)<\/div>\s*(?=<div class="packages-card-body"|<\/div>\s*<\/main|<\/body>)/g;
  const packages: RemoteCatalogEntry[] = [];
  let cardMatch: RegExpExecArray | null;
  while ((cardMatch = cardRegex.exec(html)) !== null) {
    const body = cardMatch[1] ?? "";
    const pathMatch = /data-package-path="\/packages\/([^"]+)"/.exec(body);
    if (!pathMatch) continue;
    const name = decodeNinsorPathComponent(pathMatch[1] ?? "");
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
  return {
    pageNumber,
    packages,
    ...(totalPackages !== undefined ? { totalPackages } : {}),
    ...(totalPages !== undefined ? { totalPages } : {}),
  };
}

function decodeNinsorPathComponent(value: string): string {
  try { return decodeURIComponent(value); } catch { return value; }
}

function parsePackagesCount(html: string): number | undefined {
  const match = /<span class="packages-count"[^>]*>\s*[\d,]+\s*-\s*[\d,]+\s*\/\s*([\d,]+)/.exec(html);
  if (!match) return undefined;
  const parsed = Number.parseInt((match[1] ?? "").replace(/,/g, ""), 10);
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

export function parseNinsorDevPackageNames(html: string): string[] {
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

async function fetchNpmMetadata(pkgName: string, fetchImpl: typeof fetch): Promise<RemoteCatalogEntry | undefined> {
  const url = `https://registry.npmjs.org/${encodeURIComponent(pkgName).replace(/^%40/, "@")}`;
  const response = await fetchImpl(url, {
    signal: AbortSignal.timeout(REMOTE_REQUEST_TIMEOUT_MS),
    headers: { accept: "application/json", "user-agent": "app-marketplace/1.0" },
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
