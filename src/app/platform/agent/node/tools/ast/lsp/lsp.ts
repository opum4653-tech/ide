/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { collectTsDiagnostics, getAllMarkers } from "../../../../../workspace/lsp/node/markerStore";
import { collectLanguageServerDiagnostics } from "../../../../../workspace/lsp/node/diagnosticsCollector";
import { resolveActiveCwd } from "../../fs/workspace/paths";
import { resolveScopedToolPath } from "../../fs/workspace/scopedPaths";
import { registerGuardedTool } from "../../common/toolSafety";

export interface LspDiagnosticLine {
  file: string;
  line: number;
  column: number;
  severity: string;
  code?: string;
  source?: string;
  message: string;
}

function severityRank(severity: string): number {
  if (severity === "error") return 0;
  if (severity === "warning") return 1;
  return 2;
}

function withinWorkspace(file: string, cwd: string): boolean {
  const root = resolve(cwd).toLowerCase().replace(/[\\/]+$/, "");
  const target = resolve(file).toLowerCase();
  return target === root || target.startsWith(`${root}/`) || target.startsWith(`${root}\\`);
}

export function registerLspDiagnosticsTools(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "lspDiagnostics",
    label: "Language server diagnostics",
    description:
      "Read language-server problems for the workspace or one file: live editor markers from configured " +
      "language servers plus TypeScript compiler diagnostics. Use it after an edit before you claim success.",
    access: "readonly",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        file: { type: "string", description: "Optional file path; omit to check the whole workspace" },
        limit: { type: "number", description: "Max problems to return (default 50, max 300)" },
      },
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const fileInput = typeof params.file === "string" && params.file.trim() ? params.file : undefined;
      const targetFile = fileInput ? resolveScopedToolPath(activeCwd, fileInput, { ctx, mode: "read" }) : undefined;
      const limit = Math.max(1, Math.min(300, Number(params.limit ?? 50)));

      const fromTs = (() => {
        try {
          return collectTsDiagnostics(activeCwd, targetFile, limit);
        } catch {
          return [];
        }
      })();
      const fromLanguageServers = targetFile
        ? await (async () => {
            try {
              return await collectLanguageServerDiagnostics(activeCwd, targetFile, limit);
            } catch {
              return [];
            }
          })()
        : [];
      const fromServers = getAllMarkers(Math.max(limit, 100)).filter((marker) =>
        targetFile
          ? resolve(marker.file).toLowerCase() === resolve(targetFile).toLowerCase()
          : withinWorkspace(marker.file, activeCwd),
      );

      const seen = new Set<string>();
      const merged: LspDiagnosticLine[] = [];
      for (const marker of [...fromTs, ...fromLanguageServers, ...fromServers]) {
        const key = `${marker.file}:${marker.line}:${marker.column}:${marker.code ?? ""}:${marker.message}`;
        if (seen.has(key)) continue;
        seen.add(key);
        merged.push({
          file: marker.file,
          line: marker.line,
          column: marker.column,
          severity: marker.severity,
          ...(marker.code ? { code: marker.code } : {}),
          ...(marker.source ? { source: marker.source } : {}),
          message: marker.message,
        });
      }
      merged.sort(
        (a, b) =>
          severityRank(a.severity) - severityRank(b.severity) ||
          a.file.localeCompare(b.file) ||
          a.line - b.line,
      );
      const slice = merged.slice(0, limit);
      const errors = merged.filter((d) => d.severity === "error").length;
      const warnings = merged.filter((d) => d.severity === "warning").length;

      const text =
        slice.length === 0
          ? `0 language problems found${targetFile ? ` in ${targetFile}` : ""}.`
          : [
              `${errors} error(s), ${warnings} warning(s)${merged.length > slice.length ? ` (showing ${slice.length} of ${merged.length})` : ""}:`,
              ...slice.map(
                (d) =>
                  `${d.file}:${d.line}:${d.column} ${d.severity} ${d.code ?? ""}${d.source ? ` [${d.source}]` : ""}: ${d.message}`.replace(/\s+:/, ":"),
              ),
            ].join("\n");

      return {
        content: [{ type: "text", text }],
        details: { ok: errors === 0, errors, warnings, total: merged.length, diagnostics: slice },
      };
    },
  });
}
