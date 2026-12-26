/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Combines `@earendil-works/pi-codemode` QuickJS-WASM isolation (MIT License) with
 *  Mastra Code Mode workspace stub design (Apache-2.0 License, Kepler Software, Inc.).
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
  DEFAULT_INTERRUPT_BUDGET,
  InlineCodemodeSandbox,
  loadQuickJSWasm,
  parseCodemodeSource,
  renderDeclarations,
  type CodemodeOutputItem,
  type CodemodeResult,
  type CodemodeTool,
} from "@earendil-works/pi-codemode";
import { existsSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, relative } from "node:path";
import { isWithinRoot, loadWorkspaceIgnore, resolveToolPath } from "../../tools/fs/workspace/paths";
import { registerGuardedTool } from "../../tools/common/toolSafety";

export const CODEMODE_MAX_HOST_CALLS = 40;
export const CODEMODE_MAX_FILE_BYTES = 256 * 1024;
export const CODEMODE_MAX_MEMORY_BYTES = 64 * 1024 * 1024;
export const CODEMODE_DEFAULT_TIMEOUT_MS = 12_000;
export const CODEMODE_MAX_TIMEOUT_MS = 30_000;

export interface CodeModeRunInput {
  code: string;
  baseCwd: string;
  timeoutMs?: number;
  interruptBudget?: number;
  maxHostCalls?: number;
  signal?: AbortSignal;
}

export interface CodeModeRunSummary {
  ok: boolean;
  value?: unknown;
  output: CodemodeOutputItem[];
  calls: CodemodeResult["calls"];
  error?: string;
}

function resolveQuickJsWasmPath(): string | undefined {
  try {
    return createRequire(import.meta.url).resolve("quickjs-wasi/quickjs.wasm");
  } catch {
    const candidate = join(process.cwd(), "node_modules", "quickjs-wasi", "quickjs.wasm");
    return existsSync(candidate) ? candidate : undefined;
  }
}

function resolveConfinedPath(baseCwd: string, rawPath: unknown): string {
  const resolved = resolveToolPath(baseCwd, rawPath);
  if (!isWithinRoot(baseCwd, resolved)) {
    throw new Error(`Access denied outside workspace boundary: ${String(rawPath ?? "")}`);
  }
  const rel = relative(baseCwd, resolved).replace(/\\/g, "/");
  if (rel && rel !== "." && loadWorkspaceIgnore(baseCwd).ignores(rel)) {
    throw new Error(`Path blocked by workspace ignore/sensitivity rules: ${rel}`);
  }
  return resolved;
}

export function createWorkspaceCodeModeTools(baseCwd: string, maxCalls = CODEMODE_MAX_HOST_CALLS): CodemodeTool[] {
  let hostCallCount = 0;
  const countCall = () => {
    hostCallCount += 1;
    if (hostCallCount > maxCalls) {
      throw new Error(`Code Mode exceeded maximum host tool call budget (${maxCalls}).`);
    }
  };

  return [
    {
      name: "readFile",
      description: "Read bounded UTF-8 file text inside the active workspace.",
      inputSchema: {
        type: "object",
        properties: {
          path: { type: "string" },
          startLine: { type: "number" },
          endLine: { type: "number" },
        },
        required: ["path"],
      },
      execute: async (args) => {
        countCall();
        const obj = (args && typeof args === "object" ? args : {}) as Record<string, unknown>;
        const target = resolveConfinedPath(baseCwd, obj.path);
        const info = await stat(target);
        if (!info.isFile()) throw new Error(`Not a regular file: ${String(obj.path ?? "")}`);
        if (info.size > CODEMODE_MAX_FILE_BYTES) {
          throw new Error(`File exceeds ${CODEMODE_MAX_FILE_BYTES} bytes cap (${info.size} bytes). Use startLine/endLine or targeted reads.`);
        }
        const raw = await readFile(target, "utf8");
        const lines = raw.split(/\r?\n/u);
        const start = Math.max(1, Math.min(lines.length || 1, Number(obj.startLine ?? 1)));
        const end = Math.max(start, Math.min(lines.length || 1, Number(obj.endLine ?? lines.length)));
        const slice = lines.slice(start - 1, end).join("\n");
        return {
          path: relative(baseCwd, target).replace(/\\/g, "/"),
          startLine: start,
          endLine: end,
          totalLines: lines.length,
          content: slice,
        };
      },
    },
    {
      name: "listDir",
      description: "List visible files and directories in a workspace path.",
      inputSchema: {
        type: "object",
        properties: {
          path: { type: "string" },
        },
      },
      execute: async (args) => {
        countCall();
        const obj = (args && typeof args === "object" ? args : {}) as Record<string, unknown>;
        const target = obj.path ? resolveConfinedPath(baseCwd, obj.path) : resolveToolPath(baseCwd, ".");
        const ig = loadWorkspaceIgnore(baseCwd);
        const entries = await readdir(target, { withFileTypes: true });
        return entries
          .filter((e) => {
            const rel = relative(baseCwd, join(target, e.name)).replace(/\\/g, "/");
            return e.name !== ".git" && e.name !== "node_modules" && (!rel || !ig.ignores(rel));
          })
          .slice(0, 500)
          .map((e) => ({
            name: e.name,
            kind: e.isDirectory() ? "dir" : e.isFile() ? "file" : "other",
          }));
      },
    },
    {
      name: "statFile",
      description: "Inspect size and file type inside the workspace.",
      inputSchema: {
        type: "object",
        properties: {
          path: { type: "string" },
        },
        required: ["path"],
      },
      execute: async (args) => {
        countCall();
        const obj = (args && typeof args === "object" ? args : {}) as Record<string, unknown>;
        const target = resolveConfinedPath(baseCwd, obj.path);
        const st = await stat(target);
        return {
          path: relative(baseCwd, target).replace(/\\/g, "/"),
          isFile: st.isFile(),
          isDirectory: st.isDirectory(),
          sizeBytes: st.size,
          modifiedMs: st.mtimeMs,
        };
      },
    },
    {
      name: "searchText",
      description: "Search for text or regex matches across workspace source files.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string" },
          path: { type: "string" },
          maxMatches: { type: "number" },
        },
        required: ["query"],
      },
      execute: async (args) => {
        countCall();
        const obj = (args && typeof args === "object" ? args : {}) as Record<string, unknown>;
        const query = String(obj.query ?? "").trim();
        if (!query) throw new Error("searchText requires a non-empty query");
        const startDir = obj.path ? resolveConfinedPath(baseCwd, obj.path) : resolveToolPath(baseCwd, ".");
        const maxMatches = Math.max(1, Math.min(200, Number(obj.maxMatches ?? 50)));
        const ig = loadWorkspaceIgnore(baseCwd);
        const matches: Array<{ file: string; line: number; text: string }> = [];
        const needleLower = query.toLowerCase();
        const visitedDirs = [startDir];

        while (visitedDirs.length > 0 && matches.length < maxMatches) {
          const curDir = visitedDirs.pop();
          if (!curDir) break;
          const entries = await readdir(curDir, { withFileTypes: true }).catch(() => []);
          for (const e of entries) {
            if (matches.length >= maxMatches) break;
            if (e.name === ".git" || e.name === "node_modules" || e.name === ".appTrash") continue;
            const abs = join(curDir, e.name);
            const rel = relative(baseCwd, abs).replace(/\\/g, "/");
            if (rel && ig.ignores(rel)) continue;
            if (e.isDirectory()) {
              visitedDirs.push(abs);
            } else if (e.isFile()) {
              const info = await stat(abs).catch(() => null);
              if (!info || info.size > CODEMODE_MAX_FILE_BYTES) continue;
              const raw = await readFile(abs, "utf8").catch(() => "");
              if (!raw || raw.includes("\0")) continue;
              const lines = raw.split(/\r?\n/u);
              for (let idx = 0; idx < lines.length; idx += 1) {
                const line = lines[idx] ?? "";
                if (line.toLowerCase().includes(needleLower)) {
                  matches.push({ file: rel, line: idx + 1, text: line.trim().slice(0, 240) });
                  if (matches.length >= maxMatches) break;
                }
              }
            }
          }
        }
        return matches;
      },
    },
  ];
}

export function buildCodeModeDeclarations(baseCwd: string): string {
  return renderDeclarations({ tools: createWorkspaceCodeModeTools(baseCwd) });
}

export async function runWorkspaceCodeMode(input: CodeModeRunInput): Promise<CodeModeRunSummary> {
  const parsed = parseCodemodeSource(input.code);
  const tools = createWorkspaceCodeModeTools(input.baseCwd, input.maxHostCalls ?? CODEMODE_MAX_HOST_CALLS);
  const timeoutMs = Math.max(
    500,
    Math.min(CODEMODE_MAX_TIMEOUT_MS, input.timeoutMs ?? parsed.options.timeoutMs ?? CODEMODE_DEFAULT_TIMEOUT_MS),
  );
  const wasm = loadQuickJSWasm(resolveQuickJsWasmPath());
  const sandbox = new InlineCodemodeSandbox({
    wasm,
    tools,
    timeoutMs,
    memoryLimitBytes: CODEMODE_MAX_MEMORY_BYTES,
    interruptBudget: input.interruptBudget ?? DEFAULT_INTERRUPT_BUDGET,
  });

  try {
    const res = await sandbox.execute(parsed.code, { signal: input.signal, timeoutMs });
    if (res.ok) {
      return {
        ok: true,
        value: res.value,
        output: res.output,
        calls: res.calls,
      };
    }
    return {
      ok: false,
      output: res.output,
      calls: res.calls,
      error: `${res.error.kind}: ${res.error.message}`,
    };
  } finally {
    await sandbox.close().catch(() => undefined);
  }
}

export function registerCodeModeTools(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  const stubPreview = buildCodeModeDeclarations(baseCwd);
  registerGuardedTool(ninsorAgent, {
    name: "codeMode",
    label: "Run sandboxed QuickJS analysis script",
    description: [
      "Execute an isolated ES JavaScript batch inspection script inside QuickJS-WASM (zero filesystem/network/process globals; workspace-confined tools only).",
      "Available API stubs:",
      stubPreview,
    ].join("\n"),
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        code: {
          type: "string",
          description: "JavaScript body using `await tools.readFile(...)`, `tools.listDir(...)`, `tools.searchText(...)`, `console.log(...)`, `text(...)`, or `return ...`",
        },
        timeoutMs: {
          type: "number",
          description: "Optional execution timeout in ms (500-30000, default 12000)",
        },
      },
      required: ["code"],
    },
    execute: async (_id, params, signal, _onUpdate, ctx) => {
      const cwd = (ctx as { cwd?: string } | undefined)?.cwd || baseCwd;
      const summary = await runWorkspaceCodeMode({
        code: String(params.code ?? ""),
        baseCwd: cwd,
        timeoutMs: typeof params.timeoutMs === "number" ? params.timeoutMs : undefined,
        signal,
      });

      const printed = summary.output
        .map((item) => (item.type === "text" ? item.text : `[image:${item.mimeType}]`))
        .join("\n");
      const valueText =
        summary.value !== undefined ? JSON.stringify(summary.value, null, 2) : "";
      const bodyParts = [
        ...(summary.ok ? [] : [`[CodeMode Error] ${summary.error ?? "Execution failed"}`]),
        ...(printed ? [printed] : []),
        ...(valueText ? [`Return value:\n${valueText}`] : []),
      ];

      return {
        content: [{ type: "text", text: bodyParts.join("\n\n") || "(CodeMode script completed with empty output)" }],
        details: {
          ok: summary.ok,
          value: summary.value,
          output: summary.output,
          calls: summary.calls,
          ...(summary.error ? { error: summary.error } : {}),
        },
        isError: !summary.ok,
      };
    },
  });
}
