/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { existsSync } from "node:fs";
import { extname, resolve } from "node:path";
import { createWorkspaceTsContext, offsetToLineCol } from "../ast/program";
import { recordFileEdit, recordVerification } from "../context/sessionTracker";
import { detectModelFamily } from "../context/modelPrompts";
import { recordEditToolOutcome } from "../fs/multiEditTool";

const FILE_MUTATION_TOOLS = new Set(["edit", "multiEdit", "write", "apply_patch", "astRename", "astImports"]);
const VERIFICATION_TOOLS = new Set(["astTypecheck", "testRun", "lintCheck", "buildRun", "verifyGate", "covRead"]);
const TS_JS_EXT_RE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/i;

function extractEditedPaths(input: unknown): string[] {
  if (!input || typeof input !== "object") return [];
  const obj = input as Record<string, unknown>;
  const candidates: string[] = [];
  for (const key of ["path", "file", "file_path", "target_file"]) {
    const val = obj[key];
    if (typeof val === "string" && val.trim()) candidates.push(val.trim());
  }
  if (Array.isArray(obj.edits)) {
    for (const item of obj.edits) {
      if (item && typeof item === "object" && "path" in item && typeof (item as { path?: unknown }).path === "string") {
        const p = (item as { path: string }).path.trim();
        if (p) candidates.push(p);
      }
    }
  }
  if (typeof obj.patchText === "string") {
    for (const m of obj.patchText.matchAll(/^\+\+\+\s+(?:b\/)?([^\r\n]+)/gm)) {
      if (m[1]) candidates.push(m[1].trim());
    }
  }
  return [...new Set(candidates)];
}

export function registerPostEditVerify(pi: ExtensionAPI, baseCwd: string): void {
  pi.on("tool_result", async (event, ctx) => {
    if (VERIFICATION_TOOLS.has(event.toolName)) {
      const target =
        event.input && typeof event.input === "object" && "path" in event.input && typeof (event.input as { path?: unknown }).path === "string"
          ? (event.input as { path: string }).path
          : undefined;
      recordVerification(baseCwd, {
        tool: event.toolName,
        target,
        ok: !event.isError,
      });
      return undefined;
    }

    if (FILE_MUTATION_TOOLS.has(event.toolName)) {
      const model = (ctx as { getModel?: () => { id?: string; provider?: string } | undefined } | undefined)?.getModel?.();
      recordEditToolOutcome(detectModelFamily(model?.id, model?.provider), event.toolName, !event.isError);
    }

    if (event.isError || !FILE_MUTATION_TOOLS.has(event.toolName)) return undefined;
    const rawPaths = extractEditedPaths(event.input);
    for (const rawPath of rawPaths) {
      recordFileEdit(baseCwd, resolve(baseCwd, rawPath));
    }

    const tsTargets = rawPaths
      .map((p) => resolve(baseCwd, p))
      .filter((abs) => TS_JS_EXT_RE.test(extname(abs)) && existsSync(abs));
    if (tsTargets.length === 0) return undefined;

    const diagLines: string[] = [];
    for (const file of tsTargets.slice(0, 3)) {
      try {
        const { ts, service } = createWorkspaceTsContext(baseCwd, file);
        const raw = [
          ...service.getSyntacticDiagnostics(file),
          ...service.getSemanticDiagnostics(file),
        ].slice(0, 12);
        for (const d of raw) {
          const lc = d.file && d.start !== undefined ? offsetToLineCol(d.file, d.start) : { line: 0, column: 0 };
          diagLines.push(`${file}:${lc.line}:${lc.column} TS${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`);
        }
      } catch {
        // Ignore if file sits outside compilable tsconfig context
      }
    }

    if (diagLines.length === 0) return undefined;
    const warningBlock = `\n<postEditDiagnostics count="${diagLines.length}">\n${diagLines.join("\n")}\nFix these diagnostics before concluding.\n</postEditDiagnostics>`;
    const content = Array.isArray(event.content) ? [...event.content] : [];
    content.push({ type: "text" as const, text: warningBlock });
    return { content };
  });
}
