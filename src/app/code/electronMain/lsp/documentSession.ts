/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { StdioLspConnection } from "./serverManager";

const initializedConnections = new WeakSet<StdioLspConnection>();
const openedDocumentVersions = new Map<string, number>();

export function lspFileUri(filePath: string): string {
  return pathToFileURL(resolve(filePath)).href;
}

export async function ensureLspInitialized(conn: StdioLspConnection, rootDir: string): Promise<void> {
  if (initializedConnections.has(conn)) return;
  await conn.request("initialize", {
    processId: process.pid,
    rootUri: pathToFileURL(resolve(rootDir)).href,
    capabilities: {
      textDocument: {
        publishDiagnostics: {},
        definition: {},
        references: {},
        rename: { prepareSupport: false },
      },
      workspace: { workspaceEdit: { documentChanges: false } },
    },
  });
  conn.notify("initialized", {});
  initializedConnections.add(conn);
}

export function openLspDocument(
  conn: StdioLspConnection,
  filePath: string,
  languageId: string,
): string | null {
  const abs = resolve(filePath);
  let content: string;
  try {
    content = readFileSync(abs, "utf8");
  } catch {
    return null;
  }
  const uri = lspFileUri(abs);
  const version = (openedDocumentVersions.get(uri) ?? 0) + 1;
  if (version === 1) {
    conn.notify("textDocument/didOpen", {
      textDocument: { uri, languageId, version, text: content },
    });
  } else {
    conn.notify("textDocument/didChange", {
      textDocument: { uri, version },
      contentChanges: [{ text: content }],
    });
  }
  openedDocumentVersions.set(uri, version);
  return uri;
}
