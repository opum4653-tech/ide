/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync } from "node:fs";
import { extname, resolve } from "node:path";
import type { LspMarker } from "../../../platform/lsp/common/lspTypes";
import { createWorkspaceTsContext, offsetToLineCol } from "../../../../../packages/agents/tools/src/ast/symbols/program";

const fileMarkers = new Map<string, LspMarker[]>();

export function setMarkersForFile(file: string, markers: LspMarker[]): void {
  const key = resolve(file);
  if (markers.length === 0) fileMarkers.delete(key);
  else fileMarkers.set(key, markers);
}

export function getAllMarkers(limit = 100): LspMarker[] {
  const out: LspMarker[] = [];
  for (const list of fileMarkers.values()) {
    for (const item of list) {
      out.push(item);
      if (out.length >= limit) return out;
    }
  }
  return out;
}

export function collectTsDiagnostics(cwd: string, targetFile?: string, limit = 80): LspMarker[] {
  const abs = targetFile ? resolve(cwd, targetFile) : undefined;
  if (abs && (!/\.(ts|tsx|mts|cts|js|jsx)$/i.test(extname(abs)) || !existsSync(abs))) {
    return [];
  }
  const { ts, service, program } = createWorkspaceTsContext(cwd, abs);
  const raw = abs
    ? [...service.getSyntacticDiagnostics(abs), ...service.getSemanticDiagnostics(abs)]
    : ts.getPreEmitDiagnostics(program);

  const markers: LspMarker[] = raw.slice(0, limit).map((d) => {
    const file = d.file ? resolve(d.file.fileName) : resolve(cwd);
    const startLc = d.file && d.start !== undefined ? offsetToLineCol(d.file, d.start) : { line: 1, column: 1 };
    const endLc =
      d.file && d.start !== undefined && d.length !== undefined
        ? offsetToLineCol(d.file, d.start + d.length)
        : startLc;
    const severity =
      d.category === ts.DiagnosticCategory.Error
        ? "error"
        : d.category === ts.DiagnosticCategory.Warning
          ? "warning"
          : "info";
    return {
      file,
      line: startLc.line,
      column: startLc.column,
      endLine: endLc.line,
      endColumn: endLc.column,
      severity,
      code: `TS${d.code}`,
      source: "typescript",
      message: ts.flattenDiagnosticMessageText(d.messageText, " "),
    };
  });

  if (abs) setMarkersForFile(abs, markers);
  return markers;
}
