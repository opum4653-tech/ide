/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface StorageEntry {
   
  path: string;
   
  name: string;
   
  isDir: boolean;
   
  size?: number;
   
  modifiedAt?: number;
   
  mimeType?: string;
}

export interface StorageProvider {
  id: string;
  label: string;
  isEnabled(): boolean;
   
  list(path: string): Promise<StorageEntry[]>;
   
  readText(path: string): Promise<string | null>;
   
  writeText(path: string, content: string): Promise<boolean>;
   
  delete(path: string): Promise<boolean>;
   
  makeDir(path: string): Promise<boolean>;
}

export interface LocalStorageAdapter {
  list(path: string, root: string): Promise<Array<{ name: string; path: string; kind: "directory" | "file" | "other"; size: number }>>;
  readText(path: string, root: string): Promise<string | null>;
  writeText(path: string, content: string, root: string): Promise<boolean>;
  remove(path: string, root: string): Promise<boolean>;
  makeDir(path: string, root: string): Promise<boolean>;
}

export function createLocalStorageProvider(root: string, adapter: LocalStorageAdapter, label = "Local Storage"): StorageProvider {
  const base = root.trim();
  const relativePath = (value: string) => {
    const normalized = normalizePath(value);
    return normalized === "/" ? "." : normalized.slice(1);
  };
  return {
    id: `local-storage:${base}`,
    label,
    isEnabled: () => Boolean(base),
    async list(path) {
      const entries = await adapter.list(relativePath(path), base);
      return entries.map((entry) => ({
        path: normalizePath(entry.path.startsWith(base) ? entry.path.slice(base.length) : entry.path),
        name: entry.name,
        isDir: entry.kind === "directory",
        size: entry.kind === "file" ? entry.size : undefined,
      }));
    },
    readText: (path) => adapter.readText(relativePath(path), base),
    writeText: (path, content) => adapter.writeText(relativePath(path), content, base),
    delete: (path) => adapter.remove(relativePath(path), base),
    makeDir: (path) => adapter.makeDir(relativePath(path), base),
  };
}

export interface WebDavConfig {
   
  baseUrl: string;
   
  username?: string;
   
  password?: string;
}

export interface HttpClient {
  request(method: string, url: string, opts?: { headers?: Record<string, string>; body?: string }): Promise<{
    ok: boolean;
    status: number;
    text: string;
  }>;
}

export function buildPropfindBody(): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<D:propfind xmlns:D="DAV:">
  <D:prop>
    <D:displayname/>
    <D:resourcetype/>
    <D:getcontentlength/>
    <D:getlastmodified/>
    <D:getcontenttype/>
  </D:prop>
</D:propfind>`;
}

export function parsePropfindResponse(xml: string, basePath: string): StorageEntry[] {
  const entries: StorageEntry[] = [];
   
  const responseRe = /<(?:D|d):response>([\s\S]*?)<\/(?:D|d):response>/g;
  let m: RegExpExecArray | null;
  while ((m = responseRe.exec(xml)) !== null) {
    const block = m[1];
    const href = extractXmlTag(block, "href") ?? "";
     
    const decodedHref = decodeURIComponent(href).replace(/\/$/, "");
    const decodedBase = basePath.replace(/\/$/, "");
    if (decodedHref === decodedBase || decodedHref === decodedBase + "/") continue;
    const name = decodedHref.split("/").pop() ?? "";
    if (!name) continue;
    const isDir = block.includes("collection");
    const sizeStr = extractXmlTag(block, "getcontentlength");
    const modified = extractXmlTag(block, "getlastmodified");
    const mime = extractXmlTag(block, "getcontenttype");
    entries.push({
      path: decodedHref,
      name: decodeURIComponent(name),
      isDir,
      size: sizeStr ? parseInt(sizeStr, 10) : undefined,
      modifiedAt: modified ? Date.parse(modified) || undefined : undefined,
      mimeType: mime ?? undefined,
    });
  }
  return entries;
}

function extractXmlTag(xml: string, tag: string): string | null {
  const re = new RegExp(`<(?:D|d):${tag}[^>]*>([^<]*)<`, "i");
  const m = xml.match(re);
  return m?.[1]?.trim() ?? null;
}

export function normalizePath(path: string): string {
  let p = path.trim().replace(/\\/g, "/");
  if (!p.startsWith("/")) p = "/" + p;
  p = p.replace(/\/+/g, "/");
  if (p.length > 1 && p.endsWith("/")) p = p.slice(0, -1);
  return p;
}

export function joinStoragePath(base: string, relative: string): string {
  return normalizePath(base + "/" + relative);
}

const providers: StorageProvider[] = [];

export function registerStorageProvider(p: StorageProvider): void {
  if (providers.some((x) => x.id === p.id)) return;
  providers.push(p);
}

export function unregisterStorageProvider(id: string): boolean {
  const before = providers.length;
  const idx = providers.findIndex((p) => p.id === id);
  if (idx >= 0) providers.splice(idx, 1);
  return providers.length < before;
}

export function listStorageProviders(): Array<{ id: string; label: string }> {
  return providers.filter((p) => p.isEnabled()).map((p) => ({ id: p.id, label: p.label }));
}

export function resetStorageProviders(): void {
  providers.length = 0;
}

export function getStorageProvider(id: string): StorageProvider | null {
  return providers.find((p) => p.id === id && p.isEnabled()) ?? null;
}
