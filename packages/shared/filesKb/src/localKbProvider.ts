/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { KbEntry, KbProvider } from "./knowledgeBase";
import { readZip } from "./zipReader";
import {
  extractDocxFromZip,
  extractPptxFromZip,
  extractSheetFromZip,
} from "./docPreview";

export const KB_TEXT_EXTS = [".md", ".markdown", ".mdx", ".txt", ".rst", ".log"];

export const KB_DOCX_EXTS = [".docx"];
export const KB_PPTX_EXTS = [".pptx"];
export const KB_SHEET_EXTS = [".xlsx"];
 
export const KB_OFFICE_EXTS = [...KB_DOCX_EXTS, ...KB_PPTX_EXTS, ...KB_SHEET_EXTS];

export interface DirectoryReader {
   
  listDir(path: string): Promise<Array<{ name: string; path: string; isDir: boolean }>>;
   
  readText(path: string): Promise<string | null>;
   
  readBytes?(path: string): Promise<Uint8Array | null>;
}

function extOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot).toLowerCase() : "";
}

export function isKnowledgeFile(name: string): boolean {
  return KB_TEXT_EXTS.includes(extOf(name));
}

export function isDocxFile(name: string): boolean {
  return KB_DOCX_EXTS.includes(extOf(name));
}

export function isPptxFile(name: string): boolean {
  return KB_PPTX_EXTS.includes(extOf(name));
}

export function isSheetFile(name: string): boolean {
  return KB_SHEET_EXTS.includes(extOf(name));
}

export function isOfficeFile(name: string): boolean {
  return KB_OFFICE_EXTS.includes(extOf(name));
}

export function isAnyKnowledgeFile(name: string): boolean {
  return isKnowledgeFile(name) || isOfficeFile(name);
}

export function extractOfficeText(bytes: Uint8Array, nameOrExt: string): string | null {
  const ext = extOf(nameOrExt);
  try {
    const files = readZip(bytes);
    const reader = {
      readText: (p: string) => (p in files ? new TextDecoder("utf-8").decode(files[p]) : null),
      listEntries: () => Object.keys(files),
    };
    if (ext === ".docx") {
      if (!files["word/document.xml"]) return null;
      return extractDocxFromZip(reader)?.text ?? null;
    }
    if (ext === ".pptx") {
      const extract = extractPptxFromZip(reader);
      return extract?.text ?? null;
    }
    if (ext === ".xlsx") {
      const extract = extractSheetFromZip(reader);
      return extract?.text ?? null;
    }
    return null;
  } catch {
    return null;
  }
}

export function extractDocxText(bytes: Uint8Array): string | null {
  return extractOfficeText(bytes, ".docx");
}

export function extractPptxText(bytes: Uint8Array): string | null {
  return extractOfficeText(bytes, ".pptx");
}

export function extractSheetText(bytes: Uint8Array): string | null {
  return extractOfficeText(bytes, ".xlsx");
}

export function makeSnippet(text: string, query = "", maxLen = 120): string {
  const clean = (text || "").replace(/\r/g, "").trim();
  if (!clean) return "";
  if (query) {
    const idx = clean.toLowerCase().indexOf(query.toLowerCase());
    if (idx >= 0) {
      const start = Math.max(0, idx - Math.floor(maxLen / 3));
      const snippet = clean.slice(start, start + maxLen);
      return (start > 0 ? "…" : "") + snippet + (start + maxLen < clean.length ? "…" : "");
    }
  }
   
  const firstLine = clean.split("\n").find((l) => l.replace(/^#+\s*/, "").trim().length > 0) ?? clean;
  const norm = firstLine.replace(/^#+\s*/, "").trim();
  return norm.length > maxLen ? norm.slice(0, maxLen) + "…" : norm;
}

export function fileToEntry(
  file: { name: string; path: string },
  content: string | null,
  query?: string,
): KbEntry | null {
  const title = file.name.replace(/\.[^.]+$/, "");
  const snippet = content ? makeSnippet(content, query ?? "") : undefined;
   
  if (query) {
    const q = query.toLowerCase();
    const hit =
      title.toLowerCase().includes(q) ||
      (content?.toLowerCase().includes(q) ?? false);
    if (!hit) return null;
  }
  return { id: file.path, title, snippet, source: "local", url: file.path };
}

export async function collectKnowledgeFiles(
  root: string,
  reader: DirectoryReader,
  opts: { maxDepth?: number; maxFiles?: number } = {},
): Promise<Array<{ name: string; path: string }>> {
  const maxDepth = opts.maxDepth ?? 5;
  const maxFiles = opts.maxFiles ?? 500;
  const out: Array<{ name: string; path: string }> = [];
  const seen = new Set<string>();
  const queue: Array<{ path: string; depth: number }> = [{ path: root, depth: 0 }];
  while (queue.length > 0 && out.length < maxFiles) {
    const { path, depth } = queue.shift()!;
    if (seen.has(path)) continue;
    seen.add(path);
    let entries: Array<{ name: string; path: string; isDir: boolean }>;
    try {
      entries = await reader.listDir(path);
    } catch {
      continue;
    }
    for (const e of entries) {
      if (e.isDir) {
        if (depth + 1 <= maxDepth) queue.push({ path: e.path, depth: depth + 1 });
      } else if (isAnyKnowledgeFile(e.name)) {
        if (out.length >= maxFiles) break;
        out.push({ name: e.name, path: e.path });
      }
    }
  }
  return out;
}

export function createLocalKbProvider(
  root: string,
  reader: DirectoryReader,
  options: { maxDepth?: number; maxFiles?: number; providerId?: string; label?: string } = {},
): KbProvider {
  let cache: Array<{ name: string; path: string }> | null = null;
  let lastScannedAt: number | undefined;
  const scanOnce = async () => {
    cache = await collectKnowledgeFiles(root, reader, options);
    lastScannedAt = Date.now();
    return cache;
  };
  const ensureCache = async () => {
    if (cache) return cache;
    return scanOnce();
  };
  return {
    id: options.providerId ?? "local",
    label: options.label ?? "Local folder",
    isEnabled: () => !!root,
    async list(query) {
      if (!root) return [];
      const files = await ensureCache();
      const out: KbEntry[] = [];
      for (const f of files) {
         
        let content: string | null = null;
        if (query) {
          if (isOfficeFile(f.name)) {
             
            const bytes = reader.readBytes ? await reader.readBytes(f.path).catch(() => null) : null;
            content = bytes ? extractOfficeText(bytes, f.name) : null;
          } else {
            content = await reader.readText(f.path).catch(() => null);
          }
        }
        const entry = fileToEntry(f, content, query);
        if (entry) out.push(entry);
      }
      return out;
    },
     
    async rebuild() {
      await scanOnce();
      return cache!.length;
    },
     
    getStats() {
      return {
        fileCount: cache?.length,
        lastRebuiltAt: lastScannedAt,
      };
    },
  };
}
