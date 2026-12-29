/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { createReadToolDefinition } from "@earendil-works/pi-coding-agent";
import { readFile, stat } from "node:fs/promises";
import { cpus } from "node:os";
import { relative } from "node:path";
import { executeSshBaseTool, getSessionExecutionTarget } from "../../../resources/remoteExecution";
import { registerGuardedTool } from "../../common/toolSafety";
import { normalizeInputToolPath, resolveActiveCwd } from "../workspace/paths";
import { extractSessionIdFromCtx, resolveScopedToolPath } from "../workspace/scopedPaths";
import { readDirectoryListing, resolveReadCandidatePath } from "./readDirectory";

const DEFAULT_SLICE_LINES = 250;
const MAX_SINGLE_FILE_BYTES = 4 * 1024 * 1024;
export const MAX_LINE_CHARS = 1600;

/**
 * Caps overly long single lines (e.g. minified JS bundles) so reading a few lines
 * cannot inject 40KB+ of minified tokens into model context.
 */
export function capOversizedLines(text: string, maxLineChars = MAX_LINE_CHARS): string {
  const lines = text.split(/\r?\n/);
  let changed = false;
  const capped = lines.map((line) => {
    if (line.length <= maxLineChars) return line;
    changed = true;
    return `${line.slice(0, maxLineChars)} ... [+${line.length - maxLineChars} chars truncated; use grep to inspect minified lines]`;
  });
  return changed ? capped.join("\n") : text;
}

export interface ReadBatchItem {
  path: string;
  offset?: number;
  limit?: number;
}

export interface ReadBatchEntryResult {
  path: string;
  ok: boolean;
  startLine?: number;
  endLine?: number;
  totalLines?: number;
  content?: string;
  error?: string;
}

async function mapWithAdaptiveConcurrency<T, R>(
  items: readonly T[],
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return [];
  const parallelism = Math.min(items.length, Math.max(8, (cpus().length || 4) * 2));
  const out = new Array<R>(items.length);
  let cursor = 0;
  const runWorker = async (): Promise<void> => {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) return;
      out[idx] = await worker(items[idx]!, idx);
    }
  };
  await Promise.all(Array.from({ length: parallelism }, () => runWorker()));
  return out;
}

export async function executeReadBatch(
  baseCwd: string,
  rawItems: readonly ReadBatchItem[],
  signal?: AbortSignal,
  ctx?: unknown,
): Promise<{ text: string; results: ReadBatchEntryResult[] }> {
  const results = await mapWithAdaptiveConcurrency(
    rawItems,
    async (item): Promise<ReadBatchEntryResult> => {
      if (signal?.aborted) {
        return { path: String(item.path ?? ""), ok: false, error: "Aborted" };
      }
      const reqPath = typeof item.path === "string" ? item.path.trim() : "";
      if (!reqPath) {
        return { path: "", ok: false, error: "Missing 'path'" };
      }
      try {
        const abs = resolveScopedToolPath(baseCwd, reqPath, { ctx, mode: "read" });
        const st = await stat(abs);
        if (!st.isFile()) {
          return { path: reqPath, ok: false, error: "Target is not a regular file" };
        }
        if (st.size > MAX_SINGLE_FILE_BYTES) {
          return {
            path: reqPath,
            ok: false,
            error: `File exceeds ${Math.round(MAX_SINGLE_FILE_BYTES / 1024)}KB batch limit; read targeted slices with 'read(path, offset, limit)'.`,
          };
        }
        const rawBuf = await readFile(abs);
        if (rawBuf.subarray(0, Math.min(8192, rawBuf.length)).includes(0)) {
          return { path: reqPath, ok: false, error: "Binary file skipped in readBatch." };
        }
        const raw = rawBuf.toString("utf8");
        const allLines = raw.split(/\r?\n/);
        const totalLines = allLines.length;
        const startLine =
          typeof item.offset === "number" && Number.isFinite(item.offset) && item.offset > 1
            ? Math.min(totalLines, Math.floor(item.offset))
            : 1;
        const lineLimit =
          typeof item.limit === "number" && Number.isFinite(item.limit) && item.limit > 0
            ? Math.min(totalLines, Math.floor(item.limit))
            : DEFAULT_SLICE_LINES;
        const slice = allLines.slice(startLine - 1, startLine - 1 + lineLimit);
        const endLine = startLine + slice.length - 1;
        const numbered = slice
          .map((line, idx) => `${startLine + idx}| ${capOversizedLines(line, MAX_LINE_CHARS)}`)
          .join("\n");
        const rel = relative(baseCwd, abs).replace(/\\/g, "/") || reqPath;
        return {
          path: rel.startsWith("..") ? reqPath : rel,
          ok: true,
          startLine,
          endLine,
          totalLines,
          content: numbered,
        };
      } catch (err) {
        return {
          path: reqPath,
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
  );

  const blocks = results.map((entry) => {
    if (!entry.ok) {
      return `=== ${entry.path || "(empty)"} [ERROR] ===\n${entry.error ?? "Read failed"}`;
    }
    const truncated = (entry.endLine ?? 0) < (entry.totalLines ?? 0);
    const suffix = truncated
      ? `\n... [showing L${entry.startLine}-L${entry.endLine} of ${entry.totalLines}; pass offset=${(entry.endLine ?? 0) + 1} to continue]`
      : "";
    return `=== ${entry.path} (L${entry.startLine}-L${entry.endLine}/${entry.totalLines}) ===\n${entry.content}${suffix}`;
  });

  return { text: blocks.join("\n\n"), results };
}

export function registerReadBatchTool(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "readBatch",
    label: "Batch read files",
    description:
      "Read any number of workspace text files or line ranges concurrently in a single call, scaling batch size dynamically to task scope. Prefer this over sequential single-file reads or shell Get-Content/cat loops.",
    access: "readonly",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        items: {
          type: "array",
          description: "Files and optional line slices to read in parallel",
          items: {
            type: "object",
            properties: {
              path: { type: "string", description: "File path relative to workspace root or absolute within workspace" },
              offset: { type: "number", description: "1-based start line (default 1)" },
              limit: { type: "number", description: "Max lines to read from this file (defaults to 250 when omitted)" },
            },
            required: ["path"],
          },
        },
      },
      required: ["items"],
    },
    execute: async (_id, params, signal, _onUpdate, ctx) => {
      const raw = Array.isArray(params.items)
        ? (params.items as ReadBatchItem[])
        : Array.isArray(params.files)
          ? (params.files as ReadBatchItem[])
          : [];
      if (raw.length === 0) {
        throw new Error("readBatch requires a non-empty 'items' array.");
      }
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const { text, results } = await executeReadBatch(activeCwd, raw, signal, ctx);
      return {
        content: [{ type: "text", text }],
        details: {
          ok: true,
          requestedCount: raw.length,
          results: results.map(({ path, ok, startLine, endLine, totalLines, error }) => ({
            path,
            ok,
            startLine,
            endLine,
            totalLines,
            ...(error ? { error } : {}),
          })),
        },
      };
    },
  });
}

/**
 * Wraps the upstream Pi `read` tool through `registerGuardedTool` so oversized
 * minified lines are bounded with `capOversizedLines` and workspace CWD resolves dynamically.
 */
export function registerBoundedReadTool(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  const baseDef = createReadToolDefinition(baseCwd);
  registerGuardedTool(ninsorAgent, {
    name: "read",
    label: baseDef.label,
    description: baseDef.description,
    access: "readonly",
    executionMode: "parallel",
    parameters: baseDef.parameters as unknown as Record<string, unknown>,
    execute: async (toolCallId, params, signal, onUpdate, ctx) => {
      const sessionId = extractSessionIdFromCtx(ctx);
      const sshTarget = getSessionExecutionTarget(sessionId);
      if (sshTarget.kind === "ssh") {
        return (await executeSshBaseTool(
          "read",
          sshTarget,
          (params && typeof params === "object" ? params : {}) as Record<string, unknown>,
          signal,
          onUpdate as ((partial: { content: Array<{ type: "text"; text: string }>; details: unknown }) => void) | undefined,
        )) as never;
      }

      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const rawPath =
        typeof (params as { path?: unknown } | undefined)?.path === "string"
          ? String((params as { path: string }).path).trim()
          : "";
      const scopedResolvedPath = rawPath
        ? resolveScopedToolPath(activeCwd, rawPath, { ctx, mode: "read" })
        : undefined;
      const normalizedParams =
        rawPath && scopedResolvedPath
          ? { ...(params as Record<string, unknown>), path: scopedResolvedPath }
          : params && typeof params === "object" && typeof (params as { path?: unknown }).path === "string"
            ? {
                ...(params as Record<string, unknown>),
                path: normalizeInputToolPath(String((params as { path: string }).path)),
              }
            : params;

      if (rawPath) {
        const dirListing = await readDirectoryListing(scopedResolvedPath ?? resolveReadCandidatePath(rawPath, activeCwd));
        if (dirListing) return dirListing;
      }
      const scopedDef = activeCwd === baseCwd ? baseDef : createReadToolDefinition(activeCwd);
      const res = await scopedDef.execute(
        toolCallId,
        normalizedParams as unknown as Parameters<typeof scopedDef.execute>[1],
        signal,
        onUpdate as never,
        ctx as never,
      );
      const hasImage = (res.content ?? []).some((item) => item.type === "image");
      let firstRawText = "";
      const nextContent = (res.content ?? []).map((item) => {
        if (item.type === "image") {
          return {
            type: "image" as const,
            data: String(item.data ?? ""),
            mimeType: String(item.mimeType ?? "image/png"),
          };
        }
        const rawText = String(item.text ?? "");
        if (!firstRawText) firstRawText = rawText;
        const normalized = rawText.replace(
          /Use bash:\s*sed -n [^\]]+/i,
          "File contains huge minified lines; use `grep(pattern, path)` to inspect matching snippets",
        );
        return { type: "text" as const, text: capOversizedLines(normalized, MAX_LINE_CHARS) };
      });

      let lineRange: { startLine: number; endLine: number } | undefined;
      if (!hasImage && firstRawText) {
        const rawOffset = (params as { offset?: unknown }).offset;
        const startLine =
          typeof rawOffset === "number" && Number.isFinite(rawOffset) && rawOffset >= 1
            ? Math.floor(rawOffset)
            : 1;
        const truncLines = (res.details as { truncation?: { outputLines?: unknown } } | undefined)?.truncation?.outputLines;
        if (typeof truncLines === "number" && Number.isFinite(truncLines) && truncLines > 0) {
          lineRange = { startLine, endLine: startLine + Math.floor(truncLines) - 1 };
        } else {
          const strippedNotice = firstRawText.replace(
            /\n\n\[(?:Showing lines [^\]]+|\d+ more lines in file[^\]]+)\]$/,
            "",
          );
          if (!/^\[Line \d+ is .* exceeds .* limit/i.test(strippedNotice)) {
            const count = strippedNotice.length === 0 ? 1 : strippedNotice.split("\n").length;
            lineRange = { startLine, endLine: startLine + Math.max(1, count) - 1 };
          } else {
            lineRange = { startLine, endLine: startLine };
          }
        }
      }

      const nextDetails =
        res.details || lineRange
          ? {
              ...((res.details as unknown as Record<string, unknown>) ?? {}),
              ...(lineRange ? { lineRange } : {}),
            }
          : undefined;
      return {
        content: nextContent,
        ...(nextDetails ? { details: nextDetails } : {}),
      };
    },
  });
}
