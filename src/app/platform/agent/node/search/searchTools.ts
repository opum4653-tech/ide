/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { relative } from "node:path";
import { executeSshBaseTool, getSessionExecutionTarget } from "../resources/remoteExecution";
import { isWithinRoot, resolveActiveCwd } from "../tools/fs/workspace/paths";
import { extractSessionIdFromCtx, resolveScopedToolPath } from "../tools/fs/workspace/scopedPaths";
import { registerGuardedTool } from "../tools/common/toolSafety";
import { getUnifiedSearchEngine } from "./searchEngine";

interface ResolvedSearchScope {
  subPath?: string;
  externalPath?: string;
  allowOutsideRoot: boolean;
}

function resolveSearchTargetScope(root: string, rawPath: unknown, ctx?: unknown): ResolvedSearchScope {
  const trimmed = typeof rawPath === "string" ? rawPath.trim() : "";
  if (!trimmed) return { allowOutsideRoot: false };
  const resolved = resolveScopedToolPath(root, trimmed, { ctx, mode: "read" });
  if (isWithinRoot(root, resolved)) {
    const rel = relative(root, resolved).replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
    return {
      subPath: rel && rel !== "." ? rel : undefined,
      allowOutsideRoot: false,
    };
  }
  return {
    externalPath: resolved,
    allowOutsideRoot: true,
  };
}

const MUTATING_FILE_TOOLS = new Set([
  "edit",
  "write",
  "multiEdit",
  "apply_patch",
  "fsCopy",
  "fsMove",
  "fsTrash",
  "fsRenameBatch",
  "fsReplaceInFiles",
  "astRename",
  "codeFormat",
]);

/**
 * Registers fast, bundled-ripgrep + trigram/path-indexed `grep` and `find` tools
 * (replacing runtime GitHub binary downloads) plus a tool-result live-overlay hook
 * so every file mutation is immediately visible to Search Brain queries.
 */
export function registerFastSearchTools(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  const engine = getUnifiedSearchEngine();

  // Warm the lightweight path + trigram index asynchronously without blocking startup
  void engine.startBackgroundIndexing(resolveActiveCwd(baseCwd)).catch(() => undefined);

  registerGuardedTool(ninsorAgent, {
    name: "grep",
    label: "grep",
    description:
      "Search file contents using indexed trigram filtering and bundled ripgrep verification. Respects .gitignore/.cursorignore/.appignore and active readAccess / execution scope policy.",
    access: "readonly",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        pattern: { type: "string", description: "Search pattern (regex or literal string)" },
        path: { type: "string", description: "Directory or file to search (default: workspace root)" },
        glob: { type: "string", description: "Filter files by glob pattern e.g. '*.ts' or 'src/**/*.tsx'" },
        ignoreCase: { type: "boolean", description: "Case-insensitive search (default false)" },
        literal: { type: "boolean", description: "Treat pattern as literal fixed string instead of regex (default false)" },
        context: { type: "number", description: "Lines of context before/after each match (default 0)" },
        limit: { type: "number", description: "Maximum number of matches to return (default 100)" },
      },
      required: ["pattern"],
    },
    execute: async (_id, params, signal, onUpdate, ctx) => {
      const sshTarget = getSessionExecutionTarget(extractSessionIdFromCtx(ctx));
      if (sshTarget.kind === "ssh") {
        return (await executeSshBaseTool(
          "grep",
          sshTarget,
          (params && typeof params === "object" ? params : {}) as Record<string, unknown>,
          signal,
          onUpdate as ((partial: { content: Array<{ type: "text"; text: string }>; details: unknown }) => void) | undefined,
        )) as never;
      }
      const root = resolveActiveCwd(baseCwd, ctx);
      const pattern = String(params.pattern ?? "");
      if (!pattern) throw new Error("'pattern' is required.");
      const scope = resolveSearchTargetScope(root, params.path, ctx);
      if (!params.literal && pattern.length > 500) {
        throw new Error("Search pattern exceeds maximum length of 500 characters.");
      }
      if (!params.literal) {
        try {
          new RegExp(pattern);
        } catch (err) {
          throw new Error(`Invalid regex pattern '${pattern}': ${err instanceof Error ? err.message : String(err)}`);
        }
      }

      const maxMatches = Math.max(1, Math.min(500, Number(params.limit ?? 100)));
      const res = await engine.grep(root, {
        pattern,
        literal: Boolean(params.literal),
        ignoreCase: Boolean(params.ignoreCase),
        glob: typeof params.glob === "string" ? params.glob : undefined,
        subPath: scope.subPath,
        externalPath: scope.externalPath,
        allowOutsideRoot: scope.allowOutsideRoot,
        contextLines: typeof params.context === "number" ? params.context : 0,
        maxMatches,
        signal,
      });

      const lines = res.matches.map((m) =>
        m.isContext ? `${m.file}-${m.line}- ${m.text}` : `${m.file}:${m.line}: ${m.text}`,
      );
      const matchCount = res.matches.filter((m) => !m.isContext).length;
      let text = lines.length > 0 ? lines.join("\n") : "No matches found";
      if (res.truncated) {
        text += `\n\n[${maxMatches} matches limit reached]`;
      }

      return {
        content: [{ type: "text", text }],
        details: {
          ok: true,
          matchCount,
          truncated: res.truncated,
          usedLiveFallback: res.usedLiveFallback,
          shardsQueried: res.shardsQueried,
          candidateFiles: res.candidateFiles,
          coverage: res.coverage,
          elapsedMs: Number(res.elapsedMs.toFixed(1)),
        },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "find",
    label: "find",
    description:
      "Find workspace files by glob pattern or filename using the indexed Path Index. Respects .gitignore/.appignore without spawning uncached directory walks.",
    access: "readonly",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        pattern: { type: "string", description: "Glob pattern or partial filename e.g. 'src/**/*.ts' or '*.json'" },
        path: { type: "string", description: "Subdirectory to search in (default: workspace root)" },
        limit: { type: "number", description: "Maximum number of paths to return (default 1000)" },
      },
      required: ["pattern"],
    },
    execute: async (_id, params, signal, onUpdate, ctx) => {
      const sshTarget = getSessionExecutionTarget(extractSessionIdFromCtx(ctx));
      if (sshTarget.kind === "ssh") {
        return (await executeSshBaseTool(
          "find",
          sshTarget,
          (params && typeof params === "object" ? params : {}) as Record<string, unknown>,
          signal,
          onUpdate as ((partial: { content: Array<{ type: "text"; text: string }>; details: unknown }) => void) | undefined,
        )) as never;
      }
      const root = resolveActiveCwd(baseCwd, ctx);
      const pattern = String(params.pattern ?? "").trim();
      const scope = resolveSearchTargetScope(root, params.path, ctx);
      const limit = Math.max(1, Math.min(2000, Number(params.limit ?? 1000)));
      const res = await engine.findFiles(root, {
        pattern,
        subPath: scope.subPath,
        externalPath: scope.externalPath,
        allowOutsideRoot: scope.allowOutsideRoot,
        limit,
        signal,
      });

      const out = res.files.map((f) => f.relPath).join("\n");
      return {
        content: [{ type: "text", text: out || "No files found matching pattern" }],
        details: {
          ok: true,
          count: res.files.length,
          coverage: res.coverage,
          elapsedMs: Number(res.durationMs.toFixed(1)),
        },
      };
    },
  });

  if (typeof ninsorAgent.on === "function") {
    ninsorAgent.on("tool_result", (event, ctx) => {
      const root = resolveActiveCwd(baseCwd, ctx);
      const ev = event as { toolName?: unknown; input?: Record<string, unknown> };
      const toolName = String(ev.toolName ?? "");
      if (!MUTATING_FILE_TOOLS.has(toolName) || !ev.input) return;
      const candidatePath =
        (typeof ev.input.path === "string" && ev.input.path) ||
        (typeof ev.input.file === "string" && ev.input.file) ||
        (typeof ev.input.destination === "string" && ev.input.destination) ||
        undefined;
      if (candidatePath) {
        engine.notifyFileMutated(root, candidatePath, toolName === "fsTrash");
      }
      if (toolName === "fsMove" && typeof ev.input.source === "string") {
        engine.notifyFileMutated(root, ev.input.source, true);
      }
    });
  }
}
