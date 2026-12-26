/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { createRequire } from "node:module";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type * as TS from "typescript";
import { registerGuardedTool } from "../../common/toolSafety";
import { resolveActiveCwd, resolveToolPath } from "../../fs/workspace/paths";
import {
  createWorkspaceTsContext,
  findPositionForTarget,
  offsetToLineCol,
} from "../symbols/program";

function applyTextChanges(original: string, changes: ReadonlyArray<TS.TextChange>): string {
  const sorted = [...changes].sort((a, b) => b.span.start - a.span.start);
  let text = original;
  for (const ch of sorted) {
    text = text.slice(0, ch.span.start) + ch.newText + text.slice(ch.span.start + ch.span.length);
  }
  return text;
}

export function registerAstRefactorTools(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "astRenamePreview",
    label: "Preview symbol rename",
    description: "Preview all cross-file locations that renaming a TypeScript symbol would change.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        file: { type: "string", description: "Source file containing the symbol" },
        newName: { type: "string", description: "New identifier name" },
        line: { type: "number", description: "1-based line number" },
        column: { type: "number", description: "1-based column number" },
        symbol: { type: "string", description: "Symbol identifier if line/column omitted" },
      },
      required: ["file", "newName"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const absFile = resolveToolPath(activeCwd, params.file);
      const newName = String(params.newName).trim();
      const { service, program } = createWorkspaceTsContext(activeCwd, absFile);
      const sf = program.getSourceFile(absFile);
      if (!sf) throw new Error(`File not loaded: ${absFile}`);
      const pos = findPositionForTarget(sf, {
        line: typeof params.line === "number" ? params.line : undefined,
        column: typeof params.column === "number" ? params.column : undefined,
        symbol: typeof params.symbol === "string" ? params.symbol : undefined,
      });
      const info = service.getRenameInfo(absFile, pos);
      if (!info.canRename) {
        throw new Error(info.localizedErrorMessage || "Symbol cannot be renamed.");
      }
      const locs = service.findRenameLocations(absFile, pos, false, false) ?? [];
      const edits = locs.map((loc) => {
        const targetSf = program.getSourceFile(loc.fileName);
        const lc = targetSf ? offsetToLineCol(targetSf, loc.textSpan.start) : { line: 1, column: 1 };
        return { file: resolve(loc.fileName), line: lc.line, column: lc.column, newName };
      });
      return {
        content: [{ type: "text", text: JSON.stringify({ displayName: info.displayName, edits }, null, 2) }],
        details: { ok: true, count: edits.length, edits },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "astRename",
    label: "Apply symbol rename",
    description: "Rename a symbol atomically across all referencing TypeScript/JavaScript workspace files.",
    access: "write",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        file: { type: "string", description: "Source file containing the symbol" },
        newName: { type: "string", description: "New identifier name" },
        line: { type: "number", description: "1-based line number" },
        column: { type: "number", description: "1-based column number" },
        symbol: { type: "string", description: "Symbol identifier if line/column omitted" },
      },
      required: ["file", "newName"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const absFile = resolveToolPath(activeCwd, params.file);
      const newName = String(params.newName).trim();
      const { service, program } = createWorkspaceTsContext(activeCwd, absFile);
      const sf = program.getSourceFile(absFile);
      if (!sf) throw new Error(`File not loaded: ${absFile}`);
      const pos = findPositionForTarget(sf, {
        line: typeof params.line === "number" ? params.line : undefined,
        column: typeof params.column === "number" ? params.column : undefined,
        symbol: typeof params.symbol === "string" ? params.symbol : undefined,
      });
      const info = service.getRenameInfo(absFile, pos);
      if (!info.canRename) throw new Error(info.localizedErrorMessage || "Symbol cannot be renamed.");
      const locs = service.findRenameLocations(absFile, pos, false, false) ?? [];
      const grouped = new Map<string, TS.TextChange[]>();
      for (const loc of locs) {
        const list = grouped.get(loc.fileName) ?? [];
        list.push({ span: loc.textSpan, newText: newName });
        grouped.set(loc.fileName, list);
      }
      const updatedFiles: string[] = [];
      const diffs: Array<{ path: string; old: string; new: string; isNew: boolean }> = [];
      for (const [fileName, changes] of grouped.entries()) {
        const orig = await readFile(fileName, "utf8");
        const next = applyTextChanges(orig, changes);
        await writeFile(fileName, next, "utf8");
        const abs = resolve(fileName);
        updatedFiles.push(abs);
        if (next !== orig) diffs.push({ path: abs, old: orig, new: next, isNew: false });
      }
      return {
        content: [{ type: "text", text: `Renamed '${info.displayName}' -> '${newName}' across ${updatedFiles.length} file(s).` }],
        details: { ok: true, updatedFiles, editCount: locs.length, diffs },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "astTypecheck",
    label: "TypeScript diagnostics",
    description: "Run syntactic and semantic TypeScript diagnostics on a specific file or entire tsconfig project.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        file: { type: "string", description: "Optional specific file; omit for project-wide check" },
        maxDiagnostics: { type: "number", description: "Max diagnostics to return (default 100)" },
      },
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const targetFile = typeof params.file === "string" && params.file.trim() ? resolveToolPath(activeCwd, params.file) : undefined;
      const limit = Math.max(1, Math.min(300, Number(params.maxDiagnostics ?? 100)));
      const { ts, service, program } = createWorkspaceTsContext(activeCwd, targetFile);
      const raw = targetFile
        ? [
            ...service.getSyntacticDiagnostics(targetFile),
            ...service.getSemanticDiagnostics(targetFile),
          ]
        : ts.getPreEmitDiagnostics(program);
      const slice = raw.slice(0, limit).map((d) => {
        const file = d.file ? resolve(d.file.fileName) : "<global>";
        const lc = d.file && d.start !== undefined ? offsetToLineCol(d.file, d.start) : { line: 0, column: 0 };
        return {
          file,
          line: lc.line,
          column: lc.column,
          code: `TS${d.code}`,
          message: ts.flattenDiagnosticMessageText(d.messageText, "\n"),
        };
      });
      const text = slice.length === 0
        ? "0 TypeScript errors found."
        : slice.map((d) => `${d.file}:${d.line}:${d.column} error ${d.code}: ${d.message}`).join("\n");
      return {
        content: [{ type: "text", text }],
        details: { ok: raw.length === 0, total: raw.length, diagnostics: slice },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "astImports",
    label: "Organize imports",
    description: "Sort and organize TypeScript/JavaScript imports for a file.",
    access: "write",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        file: { type: "string", description: "Target TS/JS file" },
      },
      required: ["file"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const absFile = resolveToolPath(activeCwd, params.file);
      const { ts, service } = createWorkspaceTsContext(activeCwd, absFile);
      const edits = service.organizeImports(
        { type: "file", fileName: absFile },
        ts.getDefaultFormatCodeSettings(),
        {},
      );
      let changeCount = 0;
      const diffs: Array<{ path: string; old: string; new: string; isNew: boolean }> = [];
      for (const fileEdit of edits) {
        const orig = await readFile(fileEdit.fileName, "utf8");
        const next = applyTextChanges(orig, fileEdit.textChanges);
        if (next !== orig) {
          await writeFile(fileEdit.fileName, next, "utf8");
          changeCount += fileEdit.textChanges.length;
          diffs.push({ path: resolve(fileEdit.fileName), old: orig, new: next, isNew: false });
        }
      }
      return {
        content: [{ type: "text", text: changeCount ? `Organized imports in ${absFile} (${changeCount} edit(s)).` : `Imports already clean in ${absFile}.` }],
        details: { ok: true, file: absFile, changeCount, diffs },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "astDeadCode",
    label: "Scan dead exports",
    description: "Scan TypeScript files in a directory/project for exported symbols with zero references elsewhere.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        file: { type: "string", description: "Specific file to audit for unused exports (optional)" },
        maxFiles: { type: "number", description: "Max source files to scan when file is omitted (default 40)" },
      },
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const targetFile = typeof params.file === "string" && params.file.trim() ? resolveToolPath(activeCwd, params.file) : undefined;
      const maxFiles = Math.max(1, Math.min(200, Number(params.maxFiles ?? 40)));
      const { ts, service, program } = createWorkspaceTsContext(activeCwd, targetFile);
      const files = targetFile
        ? [program.getSourceFile(targetFile)].filter((s): s is TS.SourceFile => Boolean(s))
        : program.getSourceFiles().filter((s) => !s.isDeclarationFile && resolve(s.fileName).startsWith(resolve(activeCwd))).slice(0, maxFiles);

      const unused: Array<{ file: string; line: number; symbol: string }> = [];
      for (const sf of files) {
        ts.forEachChild(sf, (node) => {
          const mods = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined;
          const isExported = Boolean(mods?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));
          if (!isExported) return;
          const nameNode = (node as { name?: TS.Node }).name;
          if (!nameNode || !ts.isIdentifier(nameNode)) return;
          const declStart = nameNode.getStart(sf);
          const declFile = resolve(sf.fileName);
          const refs = service.getReferencesAtPosition(sf.fileName, declStart) ?? [];
          const externalRefs = refs.filter(
            (r) => !(r as { isDefinition?: boolean }).isDefinition && (resolve(r.fileName) !== declFile || r.textSpan.start !== declStart),
          );
          if (externalRefs.length === 0) {
            unused.push({
              file: declFile,
              line: offsetToLineCol(sf, declStart).line,
              symbol: nameNode.text,
            });
          }
        });
      }
      return {
        content: [
          {
            type: "text",
            text: unused.length
              ? unused.map((u) => `${u.file}:${u.line} unused export '${u.symbol}'`).join("\n")
              : "No unreferenced exports detected in scanned files.",
          },
        ],
        details: { ok: true, count: unused.length, unused },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "codeFormat",
    label: "Format file",
    description: "Format a file using Prettier (if available in workspace) or TypeScript's built-in formatter.",
    access: "write",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        file: { type: "string", description: "Target file path to format" },
      },
      required: ["file"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const absFile = resolveToolPath(activeCwd, params.file);
      const original = await readFile(absFile, "utf8");
      try {
        const req = createRequire(join(activeCwd, "package.json"));
        const prettier = req("prettier") as {
          resolveConfig: (f: string) => Promise<Record<string, unknown> | null>;
          format: (src: string, opts: Record<string, unknown>) => Promise<string>;
        };
        const cfg = (await prettier.resolveConfig(absFile)) ?? {};
        const formatted = await prettier.format(original, { ...cfg, filepath: absFile });
        if (formatted !== original) await writeFile(absFile, formatted, "utf8");
        return {
          content: [{ type: "text", text: `Formatted ${absFile} with Prettier (changed=${formatted !== original}).` }],
          details: {
            ok: true,
            formatter: "prettier",
            changed: formatted !== original,
            diffs: formatted !== original ? [{ path: absFile, old: original, new: formatted, isNew: false }] : [],
          },
        };
      } catch {
        const { ts, service } = createWorkspaceTsContext(activeCwd, absFile);
        const edits = service.getFormattingEditsForDocument(absFile, ts.getDefaultFormatCodeSettings());
        const formatted = applyTextChanges(original, edits);
        if (formatted !== original) await writeFile(absFile, formatted, "utf8");
        return {
          content: [{ type: "text", text: `Formatted ${absFile} with TypeScript formatter (changed=${formatted !== original}).` }],
          details: {
            ok: true,
            formatter: "typescript",
            changed: formatted !== original,
            diffs: formatted !== original ? [{ path: absFile, old: original, new: formatted, isNew: false }] : [],
          },
        };
      }
    },
  });
}
