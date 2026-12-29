/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { readFile, realpath, writeFile } from "node:fs/promises";
import { extname, isAbsolute, relative, resolve } from "node:path";

async function resolveInsideWorkspace(base: string, rawPath: string): Promise<string> {
  const realBase = await realpath(base).catch(() => resolve(base));
  const candidate = resolve(realBase, String(rawPath ?? ""));
  const realCandidate = await realpath(candidate).catch(() => candidate);
  const lhs = process.platform === "win32" ? realBase.toLowerCase() : realBase;
  const rhs = process.platform === "win32" ? realCandidate.toLowerCase() : realCandidate;
  const rel = relative(lhs, rhs);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) {
    throw new Error(`Path escapes workspace root: ${rawPath}`);
  }
  return candidate;
}

export function debugTagToken(filePath: string): string {
  const ext = extname(filePath).toLowerCase();
  if (ext === ".py" || ext === ".sh" || ext === ".rb" || ext === ".yml" || ext === ".yaml") {
    return "# __dbg__";
  }
  return "// __dbg__";
}

export function injectDebugLogTags(
  source: string,
  filePath: string,
  insertions: ReadonlyArray<{ line: number; statement: string }>,
): { content: string; insertedCount: number } {
  if (insertions.length === 0) return { content: source, insertedCount: 0 };
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const lines = source.split(/\r?\n/u);
  const token = debugTagToken(filePath);
  const sorted = [...insertions].sort((a, b) => b.line - a.line);
  let insertedCount = 0;

  for (const item of sorted) {
    const idx = Math.max(0, Math.min(lines.length, item.line - 1));
    const refLine = lines[idx] ?? lines[Math.max(0, idx - 1)] ?? "";
    const indent = /^(\s*)/.exec(refLine)?.[1] ?? "";
    const stmt = item.statement.trim();
    if (!stmt) continue;
    lines.splice(idx, 0, `${indent}${stmt} ${token}`);
    insertedCount += 1;
  }

  return { content: lines.join(eol), insertedCount };
}

export function stripDebugLogTags(source: string): { content: string; removedCount: number } {
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const lines = source.split(/\r?\n/u);
  const markerRe = /(?:\/\/|#)\s*__dbg__\s*$/u;
  const kept: string[] = [];
  let removedCount = 0;
  for (const line of lines) {
    if (markerRe.test(line)) {
      removedCount += 1;
      continue;
    }
    kept.push(line);
  }
  return { content: kept.join(eol), removedCount };
}

export default function createDebugLoopExtension(api?: ExtensionAPI): ExtensionFactory | void {
  const register = (ninsorAgent: ExtensionAPI): void => {
    const toolApi = ninsorAgent as unknown as {
      registerTool?: (def: Record<string, unknown>) => void;
    };
    if (typeof toolApi.registerTool !== "function") return;

    toolApi.registerTool({
      name: "debugSetup",
      label: "Instrument temporary runtime debug logs",
      description:
        "Insert tagged temporary debug log statements into a workspace file for reproduction; tags are stripped automatically later via debugCleanup.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Target file path relative to workspace root" },
          insertions: {
            type: "array",
            items: {
              type: "object",
              properties: {
                line: { type: "number" },
                statement: { type: "string" },
              },
              required: ["line", "statement"],
            },
          },
        },
        required: ["path", "insertions"],
      },
      execute: async (_id: string, params: Record<string, unknown>, _s: unknown, _u: unknown, ctx?: { cwd?: string }) => {
        const base = ctx?.cwd || process.cwd();
        const abs = await resolveInsideWorkspace(base, String(params.path ?? ""));
        const raw = await readFile(abs, "utf8");
        const insertions = Array.isArray(params.insertions)
          ? (params.insertions as Array<{ line: number; statement: string }>)
          : [];
        const res = injectDebugLogTags(raw, abs, insertions);
        await writeFile(abs, res.content, "utf8");
        return {
          content: [{ type: "text", text: `Injected ${res.insertedCount} temporary debug log(s) into ${abs}.` }],
          details: { ok: true, path: abs, insertedCount: res.insertedCount },
        };
      },
    });

    toolApi.registerTool({
      name: "debugCleanup",
      label: "Remove temporary debug instrumentation tags",
      description: "Strip all temporary `__dbg__` tagged log lines from specified workspace files after debugging completes.",
      parameters: {
        type: "object",
        properties: {
          paths: { type: "array", items: { type: "string" } },
        },
        required: ["paths"],
      },
      execute: async (_id: string, params: Record<string, unknown>, _s: unknown, _u: unknown, ctx?: { cwd?: string }) => {
        const base = ctx?.cwd || process.cwd();
        const rawPaths = Array.isArray(params.paths) ? (params.paths as string[]) : [];
        let totalRemoved = 0;
        for (const p of rawPaths) {
          const abs = await resolveInsideWorkspace(base, String(p));
          const raw = await readFile(abs, "utf8");
          const res = stripDebugLogTags(raw);
          if (res.removedCount > 0) {
            await writeFile(abs, res.content, "utf8");
            totalRemoved += res.removedCount;
          }
        }
        return {
          content: [{ type: "text", text: `Cleaned ${totalRemoved} temporary debug log line(s) across ${rawPaths.length} file(s).` }],
          details: { ok: true, removedCount: totalRemoved },
        };
      },
    });
  };

  if (api && typeof (api as unknown as { registerTool?: unknown }).registerTool === "function") {
    register(api);
    return;
  }
  return register;
}
