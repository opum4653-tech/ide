/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import type { LspMarker } from "../../../platform/lsp/common/lspTypes";
import {
  getLspServerRegistry,
  type StdioLspConnection,
  matchLspSpecForFile,
} from "./serverManager";

const initializedConnections = new WeakSet<StdioLspConnection>();
const openedUris = new Set<string>();
const latestDiagnostics = new Map<string, LspMarker[]>();

function uriFor(filePath: string): string {
  return pathToFileURL(filePath).href;
}

function toSeverity(value: unknown): LspMarker["severity"] {
  const n = typeof value === "number" ? value : 1;
  if (n === 1) return "error";
  if (n === 2) return "warning";
  if (n === 3) return "info";
  return "hint";
}

async function ensureInitialized(conn: StdioLspConnection, rootDir: string): Promise<void> {
  if (initializedConnections.has(conn)) return;
  await conn.request("initialize", {
    processId: process.pid,
    rootUri: pathToFileURL(rootDir).href,
    capabilities: { textDocument: { publishDiagnostics: {} } },
  });
  conn.notify("initialized", {});
  initializedConnections.add(conn);
}

function waitForDiagnostics(uri: string, timeoutMs: number): Promise<LspMarker[]> {
  return new Promise((resolvePromise) => {
    const existing = latestDiagnostics.get(uri);
    // If diagnostics already cached for this uri, resolve immediately.
    // Otherwise wait for a publishDiagnostics notification.
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolvePromise(latestDiagnostics.get(uri) ?? []);
    }, timeoutMs);

    // Poll the cached diagnostic map until a fresh publish arrives or timeout.
    const interval = setInterval(() => {
      if (settled) {
        clearInterval(interval);
        return;
      }
      const current = latestDiagnostics.get(uri);
      if (current !== undefined && current !== existing) {
        settled = true;
        clearInterval(interval);
        clearTimeout(timer);
        resolvePromise(current);
      }
    }, 50);
  });
}

export async function collectLanguageServerDiagnostics(
  cwd: string,
  targetFile: string,
  limit = 80,
  timeoutMs = 1500,
): Promise<LspMarker[]> {
  const abs = resolve(cwd, targetFile);
  const spec = matchLspSpecForFile(abs);
  if (!spec) return [];

  const registry = getLspServerRegistry();
  const { rootDir } = registry.resolveRootForFile(abs, cwd);
  const conn = registry.getOrStartServerForFile(abs, cwd);
  if (!conn) return [];

  // Register notification handler once per connection.
  const handlerKey = (conn as unknown as { __diagHandler?: boolean }).__diagHandler;
  if (!handlerKey) {
    (conn as unknown as { __diagHandler?: boolean }).__diagHandler = true;
    conn.onNotification("textDocument/publishDiagnostics", (params: unknown) => {
      const p = params as { uri?: string; diagnostics?: unknown[] };
      if (!p?.uri) return;
      const markers: LspMarker[] = (p.diagnostics ?? []).map((d) => {
        const diag = d as {
          range?: { start?: { line?: number; character?: number }; end?: { line?: number; character?: number } };
          severity?: number;
          code?: unknown;
          source?: string;
          message?: string;
        };
        const startLine = (diag.range?.start?.line ?? 0) + 1;
        const startCol = (diag.range?.start?.character ?? 0) + 1;
        const endLine = (diag.range?.end?.line ?? diag.range?.start?.line ?? 0) + 1;
        const endCol = (diag.range?.end?.character ?? diag.range?.start?.character ?? 0) + 1;
        return {
          file: abs,
          line: startLine,
          column: startCol,
          endLine,
          endColumn: endCol,
          severity: toSeverity(diag.severity),
          code: diag.code !== undefined ? String(diag.code) : undefined,
          source: diag.source ?? spec.languageId,
          message: diag.message ?? "",
        };
      });
      latestDiagnostics.set(p.uri, markers);
    });
  }

  try {
    await ensureInitialized(conn, rootDir);
  } catch {
    return [];
  }

  const uri = uriFor(abs);
  let content = "";
  try {
    content = readFileSync(abs, "utf8");
  } catch {
    return [];
  }

  if (!openedUris.has(uri)) {
    conn.notify("textDocument/didOpen", {
      textDocument: { uri, languageId: spec.languageId, version: 1, text: content },
    });
    openedUris.add(uri);
  } else {
    conn.notify("textDocument/didChange", {
      textDocument: { uri, version: Date.now() },
      contentChanges: [{ text: content }],
    });
  }

  const markers = await waitForDiagnostics(uri, timeoutMs);
  const result = markers.slice(0, limit);
  // Store in marker store cache via caller; return.
  return result;
}