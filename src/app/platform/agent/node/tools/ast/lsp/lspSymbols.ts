/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ensureLspInitialized, openLspDocument } from "../../../../../../code/electronMain/lsp/documentSession";
import {
  getLspServerRegistry,
  matchLspSpecForFile,
  type StdioLspConnection,
} from "../../../../../../code/electronMain/lsp/serverManager";
import { withMultiFileWriteLocks } from "../../fs/workspace/fileWriteQueue";
import { resolveActiveCwd, resolveToolPath } from "../../fs/workspace/paths";
import { registerGuardedTool } from "../../common/toolSafety";

export interface LspPosition {
  line: number;
  character: number;
}

export interface LspRange {
  start: LspPosition;
  end: LspPosition;
}

export interface LspTextEdit {
  range: LspRange;
  newText: string;
}

export interface LspLocation {
  file: string;
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
}

const LSP_REQUEST_TIMEOUT_MS = 8000;

function requestWithTimeout<T>(
  conn: StdioLspConnection,
  method: string,
  params: unknown,
  timeoutMs = LSP_REQUEST_TIMEOUT_MS,
): Promise<T> {
  return new Promise<T>((resolvePromise, rejectPromise) => {
    const timer = setTimeout(() => {
      rejectPromise(new Error(`Language server request timed out: ${method}`));
    }, timeoutMs);
    conn.request(method, params).then(
      (value) => {
        clearTimeout(timer);
        resolvePromise(value as T);
      },
      (error: unknown) => {
        clearTimeout(timer);
        rejectPromise(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

export function applyLspTextEdits(content: string, edits: readonly LspTextEdit[]): string {
  const starts: number[] = [0];
  for (let i = 0; i < content.length; i += 1) {
    if (content[i] === "\n") starts.push(i + 1);
  }
  const toOffset = (position: LspPosition): number => {
    const rawLine = Number.isFinite(position.line) ? Math.floor(position.line) : 0;
    const line = Math.max(0, Math.min(starts.length - 1, rawLine));
    const lineStart = starts[line]!;
    let lineEnd = line + 1 < starts.length ? starts[line + 1]! - 1 : content.length;
    if (lineEnd > lineStart && content[lineEnd - 1] === "\r") lineEnd -= 1;
    const rawChar = Number.isFinite(position.character) ? Math.floor(position.character) : 0;
    return Math.max(lineStart, Math.min(Math.max(lineEnd, lineStart), lineStart + Math.max(0, rawChar)));
  };

  const resolved = edits.map((edit) => {
    const start = toOffset(edit.range.start);
    const end = toOffset(edit.range.end);
    if (end < start) throw new Error("Invalid language server edit range: end before start.");
    return { start, end, newText: edit.newText ?? "" };
  });
  resolved.sort((a, b) => b.start - a.start || b.end - a.end);

  let out = content;
  let floor = content.length + 1;
  for (const edit of resolved) {
    if (edit.end > floor) throw new Error("Overlapping language server edits are not supported.");
    out = out.slice(0, edit.start) + edit.newText + out.slice(edit.end);
    floor = edit.start;
  }
  return out;
}

export function extractWorkspaceEditFiles(
  workspaceEdit: unknown,
): Array<{ uri: string; edits: LspTextEdit[] }> {
  if (!workspaceEdit || typeof workspaceEdit !== "object") return [];
  const rec = workspaceEdit as {
    changes?: Record<string, unknown>;
    documentChanges?: unknown[];
  };
  const byUri = new Map<string, LspTextEdit[]>();
  const add = (uri: unknown, edits: unknown): void => {
    if (typeof uri !== "string" || !Array.isArray(edits)) return;
    const clean = edits
      .filter(
        (edit): edit is LspTextEdit =>
          Boolean(
            edit &&
              typeof edit === "object" &&
              (edit as LspTextEdit).range &&
              typeof (edit as LspTextEdit).newText === "string",
          ),
      )
      .map((edit) => ({ range: edit.range, newText: edit.newText }));
    if (clean.length === 0) return;
    byUri.set(uri, [...(byUri.get(uri) ?? []), ...clean]);
  };

  if (rec.changes && typeof rec.changes === "object") {
    for (const [uri, edits] of Object.entries(rec.changes)) add(uri, edits);
  }
  if (Array.isArray(rec.documentChanges)) {
    for (const change of rec.documentChanges) {
      const entry = change as { textDocument?: { uri?: string }; edits?: unknown };
      if (entry?.textDocument?.uri) add(entry.textDocument.uri, entry.edits);
    }
  }
  return [...byUri.entries()].map(([uri, edits]) => ({ uri, edits }));
}

export function resolveWorkspaceEditTargets(
  activeCwd: string,
  workspaceEdit: unknown,
): Array<{ absFile: string; edits: LspTextEdit[] }> {
  const targetMap = new Map<string, LspTextEdit[]>();
  for (const file of extractWorkspaceEditFiles(workspaceEdit)) {
    if (!file.uri.startsWith("file://")) {
      throw new Error(`Refusing to edit non-file URI from language server: ${file.uri}`);
    }
    let abs = "";
    try {
      abs = resolve(fileURLToPath(file.uri));
    } catch {
      throw new Error(`Invalid file URI from language server: ${file.uri}`);
    }
    const confined = resolveToolPath(activeCwd, abs);
    targetMap.set(confined, [...(targetMap.get(confined) ?? []), ...file.edits]);
  }
  return [...targetMap.entries()].map(([absFile, edits]) => ({ absFile, edits }));
}

function uriToFile(uri: string): string {
  if (!uri.startsWith("file://")) return uri;
  try {
    return resolve(fileURLToPath(uri));
  } catch {
    return uri;
  }
}

function toLocation(raw: unknown): LspLocation | null {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as {
    uri?: unknown;
    targetUri?: unknown;
    range?: LspRange;
    targetSelectionRange?: LspRange;
    targetRange?: LspRange;
  };
  const rawUri =
    typeof rec.uri === "string"
      ? rec.uri
      : typeof rec.targetUri === "string"
        ? rec.targetUri
        : undefined;
  if (!rawUri) return null;
  const range = rec.range ?? rec.targetSelectionRange ?? rec.targetRange;
  if (!range?.start) return null;
  const startLine = Math.floor(range.start.line ?? 0);
  const startChar = Math.floor(range.start.character ?? 0);
  const end = range.end ?? range.start;
  return {
    file: uriToFile(rawUri),
    line: startLine + 1,
    column: startChar + 1,
    endLine: Math.floor(end.line ?? startLine) + 1,
    endColumn: Math.floor(end.character ?? startChar) + 1,
  };
}

function normalizeLocations(result: unknown): LspLocation[] {
  const list = Array.isArray(result) ? result : result ? [result] : [];
  return list.map(toLocation).filter((item): item is LspLocation => item !== null);
}

function readPosition(params: Record<string, unknown>): LspPosition {
  const line = Number(params.line);
  const column = Number(params.column);
  if (!Number.isInteger(line) || line < 1) throw new Error("'line' must be a 1-based integer.");
  if (!Number.isInteger(column) || column < 1) throw new Error("'column' must be a 1-based integer.");
  return { line: line - 1, character: column - 1 };
}

interface OpenedLspContext {
  conn: StdioLspConnection;
  uri: string;
  absFile: string;
}

async function openLspForFile(activeCwd: string, fileInput: unknown): Promise<OpenedLspContext> {
  const absFile = resolveToolPath(activeCwd, fileInput);
  const spec = matchLspSpecForFile(absFile);
  if (!spec) {
    throw new Error(
      `No language server mapping exists for ${absFile}. Supported languages: typescript, python, php, go, rust.`,
    );
  }
  const registry = getLspServerRegistry();
  const { rootDir } = registry.resolveRootForFile(absFile, activeCwd);
  const conn = registry.getOrStartServerForFile(absFile, activeCwd);
  if (!conn) {
    const candidates = spec.commandCandidates.map((candidate) => candidate.command).join(", ");
    throw new Error(
      `No language server is installed for ${spec.languageId}. Install one of: ${candidates}.`,
    );
  }
  await ensureLspInitialized(conn, rootDir);
  const uri = openLspDocument(conn, absFile, spec.languageId);
  if (!uri) throw new Error(`Cannot read file: ${absFile}`);
  return { conn, uri, absFile };
}

const positionSchema = {
  file: { type: "string", description: "Target source file path" },
  line: { type: "number", description: "1-based line number" },
  column: { type: "number", description: "1-based column number" },
};

export function registerLspSymbolTools(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "lspDefinition",
    label: "LSP go to definition",
    description:
      "Resolve the definition location of a symbol at file:line:column through the language server for Python, PHP, Go, Rust, or TypeScript/JavaScript.",
    access: "readonly",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: positionSchema,
      required: ["file", "line", "column"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const position = readPosition(params);
      const opened = await openLspForFile(activeCwd, params.file);
      const result = await requestWithTimeout<unknown>(opened.conn, "textDocument/definition", {
        textDocument: { uri: opened.uri },
        position,
      });
      const locations = normalizeLocations(result);
      return {
        content: [
          {
            type: "text",
            text: locations.length ? JSON.stringify(locations, null, 2) : "No definition found.",
          },
        ],
        details: { ok: true, count: locations.length, locations },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "lspReferences",
    label: "LSP find references",
    description:
      "Find workspace references to a symbol at file:line:column through the language server for Python, PHP, Go, Rust, or TypeScript/JavaScript.",
    access: "readonly",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        ...positionSchema,
        includeDeclaration: {
          type: "boolean",
          description: "Include the declaration itself (default true)",
        },
      },
      required: ["file", "line", "column"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const position = readPosition(params);
      const opened = await openLspForFile(activeCwd, params.file);
      const result = await requestWithTimeout<unknown>(opened.conn, "textDocument/references", {
        textDocument: { uri: opened.uri },
        position,
        context: { includeDeclaration: params.includeDeclaration !== false },
      });
      const locations = normalizeLocations(result);
      return {
        content: [
          {
            type: "text",
            text: locations.length ? JSON.stringify(locations, null, 2) : "No references found.",
          },
        ],
        details: { ok: true, count: locations.length, locations },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "lspRename",
    label: "LSP rename symbol",
    description:
      "Rename a symbol across workspace files through the language server for Python, PHP, Go, Rust, or TypeScript/JavaScript. Edits outside the active workspace are refused.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        ...positionSchema,
        newName: {
          type: "string",
          description: "New symbol name (no whitespace or control characters, max 200 chars)",
        },
      },
      required: ["file", "line", "column", "newName"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const position = readPosition(params);
      const newName = typeof params.newName === "string" ? params.newName.trim() : "";
      if (!newName || newName.length > 200 || /[\s\p{C}]/u.test(newName)) {
        throw new Error(
          "'newName' must be a non-empty name without whitespace or control characters (max 200 chars).",
        );
      }
      const opened = await openLspForFile(activeCwd, params.file);
      const edit = await requestWithTimeout<unknown>(opened.conn, "textDocument/rename", {
        textDocument: { uri: opened.uri },
        position,
        newName,
      });
      const targets = resolveWorkspaceEditTargets(activeCwd, edit);
      if (targets.length === 0) {
        throw new Error("The language server returned no rename edits for this position.");
      }
      const planned = await withMultiFileWriteLocks(
        targets.map((target) => target.absFile),
        async () => {
          const prepared: Array<{ absFile: string; content: string; editCount: number }> = [];
          for (const target of targets) {
            const original = await readFile(target.absFile, "utf8");
            prepared.push({
              absFile: target.absFile,
              content: applyLspTextEdits(original, target.edits),
              editCount: target.edits.length,
            });
          }
          for (const item of prepared) {
            await writeFile(item.absFile, item.content, "utf8");
          }
          return prepared;
        },
      );
      const files = planned.map((item) => ({ file: item.absFile, edits: item.editCount }));
      const totalEdits = files.reduce((sum, item) => sum + item.edits, 0);
      return {
        content: [
          {
            type: "text",
            text:
              `Renamed symbol to '${newName}' in ${files.length} file(s), ${totalEdits} edit(s):\n` +
              files.map((item) => `- ${item.file} (${item.edits})`).join("\n"),
          },
        ],
        details: { ok: true, newName, filesChanged: files.length, editCount: totalEdits, files },
      };
    },
  });
}
