/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type * as TS from "typescript";
import { parseCodeFile } from "../../../context/codebaseParser";
import { registerGuardedTool } from "../../common/toolSafety";
import { resolveActiveCwd } from "../../fs/workspace/paths";
import { resolveScopedToolPath } from "../../fs/workspace/scopedPaths";
import {
  createWorkspaceTsContext,
  findPositionForTarget,
  offsetToLineCol,
} from "./program";

interface OutlineEntry {
  name: string;
  kind: string;
  startLine: number;
  endLine: number;
  children?: OutlineEntry[];
}

function mapNavTree(tree: TS.NavigationTree, sf: TS.SourceFile): OutlineEntry {
  const span = tree.spans[0];
  const startLine = span ? offsetToLineCol(sf, span.start).line : 1;
  const endLine = span ? offsetToLineCol(sf, span.start + span.length).line : startLine;
  const children = tree.childItems?.map((c) => mapNavTree(c, sf));
  return {
    name: tree.text,
    kind: tree.kind,
    startLine,
    endLine,
    ...(children && children.length > 0 ? { children } : {}),
  };
}

export function registerAstNavigationTools(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "astOutline",
    label: "AST outline",
    description:
      "Parse functions, classes, interfaces, types, and methods with exact line spans for TS/JS and tree-sitter supported languages (Python, Rust, Go, C/C++, Java).",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        file: { type: "string", description: "Target source file path" },
      },
      required: ["file"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const absFile = resolveScopedToolPath(activeCwd, params.file, { ctx, mode: "read" });
      try {
        const { service, program } = createWorkspaceTsContext(activeCwd, absFile);
        const sf = program.getSourceFile(absFile);
        if (sf) {
          const tree = service.getNavigationTree(absFile);
          const outline = mapNavTree(tree, sf);
          return {
            content: [{ type: "text", text: JSON.stringify(outline, null, 2) }],
            details: { ok: true, file: absFile, outline },
          };
        }
      } catch {
        // Fall through to multi-language tree-sitter parser below
      }
      const rawContent = await readFile(absFile, "utf8");
      const parsed = await parseCodeFile(activeCwd, absFile, rawContent);
      const fallbackOutline: OutlineEntry = {
        name: absFile,
        kind: parsed.language,
        startLine: 1,
        endLine: Math.max(1, rawContent.split(/\r?\n/).length),
        children: parsed.symbols.map((sym) => ({
          name: sym.name,
          kind: sym.kind,
          startLine: sym.line,
          endLine: sym.endLine ?? sym.line,
        })),
      };
      return {
        content: [{ type: "text", text: JSON.stringify(fallbackOutline, null, 2) }],
        details: { ok: true, file: absFile, language: parsed.language, outline: fallbackOutline },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "astDef",
    label: "Go to definition",
    description: "Resolve the exact declaration file and line/column of a symbol via TypeScript compiler.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        file: { type: "string", description: "Source file containing the symbol" },
        line: { type: "number", description: "1-based line number" },
        column: { type: "number", description: "1-based column number" },
        symbol: { type: "string", description: "Fallback symbol identifier if line/column omitted" },
      },
      required: ["file"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const absFile = resolveScopedToolPath(activeCwd, params.file, { ctx, mode: "read" });
      const { service, program } = createWorkspaceTsContext(activeCwd, absFile);
      const sf = program.getSourceFile(absFile);
      if (!sf) throw new Error(`File not loaded: ${absFile}`);
      const pos = findPositionForTarget(sf, {
        line: typeof params.line === "number" ? params.line : undefined,
        column: typeof params.column === "number" ? params.column : undefined,
        symbol: typeof params.symbol === "string" ? params.symbol : undefined,
      });
      const defs = service.getDefinitionAtPosition(absFile, pos) ?? [];
      const mapped = defs.map((d) => {
        const targetSf = program.getSourceFile(d.fileName);
        const lc = targetSf ? offsetToLineCol(targetSf, d.textSpan.start) : { line: 1, column: 1 };
        return { file: resolve(d.fileName), line: lc.line, column: lc.column, kind: d.kind, name: d.name };
      });
      return {
        content: [{ type: "text", text: mapped.length ? JSON.stringify(mapped, null, 2) : "No definition found." }],
        details: { ok: true, count: mapped.length, definitions: mapped },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "astRefs",
    label: "Find references",
    description: "Find all cross-file references to a symbol across the TypeScript/JavaScript project.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        file: { type: "string", description: "Source file containing the symbol" },
        line: { type: "number", description: "1-based line number" },
        column: { type: "number", description: "1-based column number" },
        symbol: { type: "string", description: "Symbol identifier if line/column omitted" },
      },
      required: ["file"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const absFile = resolveScopedToolPath(activeCwd, params.file, { ctx, mode: "read" });
      const { service, program } = createWorkspaceTsContext(activeCwd, absFile);
      const sf = program.getSourceFile(absFile);
      if (!sf) throw new Error(`File not loaded: ${absFile}`);
      const pos = findPositionForTarget(sf, {
        line: typeof params.line === "number" ? params.line : undefined,
        column: typeof params.column === "number" ? params.column : undefined,
        symbol: typeof params.symbol === "string" ? params.symbol : undefined,
      });
      const refs = service.getReferencesAtPosition(absFile, pos) ?? [];
      const items = refs.map((r) => {
        const refSf = program.getSourceFile(r.fileName);
        const lc = refSf ? offsetToLineCol(refSf, r.textSpan.start) : { line: 1, column: 1 };
        const lineText = refSf ? refSf.text.split(/\r?\n/)[lc.line - 1]?.trim() ?? "" : "";
        return {
          file: resolve(r.fileName),
          line: lc.line,
          column: lc.column,
          isWriteAccess: Boolean(r.isWriteAccess),
          preview: lineText,
        };
      });
      const formatted = items.map((i) => `${i.file}:${i.line}:${i.column}${i.isWriteAccess ? " [write]" : ""}  ${i.preview}`).join("\n");
      return {
        content: [{ type: "text", text: formatted || "No references found." }],
        details: { ok: true, count: items.length, references: items },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "astCalls",
    label: "Call hierarchy",
    description: "Inspect incoming callers and outgoing callees for a function or method.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        file: { type: "string", description: "Source file path" },
        line: { type: "number", description: "1-based line number" },
        column: { type: "number", description: "1-based column number" },
        symbol: { type: "string", description: "Function/method name if line/column omitted" },
      },
      required: ["file"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const absFile = resolveScopedToolPath(activeCwd, params.file, { ctx, mode: "read" });
      const { service, program } = createWorkspaceTsContext(activeCwd, absFile);
      const sf = program.getSourceFile(absFile);
      if (!sf) throw new Error(`File not loaded: ${absFile}`);
      const pos = findPositionForTarget(sf, {
        line: typeof params.line === "number" ? params.line : undefined,
        column: typeof params.column === "number" ? params.column : undefined,
        symbol: typeof params.symbol === "string" ? params.symbol : undefined,
      });
      const itemOrItems = service.prepareCallHierarchy(absFile, pos);
      const root = Array.isArray(itemOrItems) ? itemOrItems[0] : itemOrItems;
      if (!root) {
        return { content: [{ type: "text", text: "No call hierarchy item at target." }], details: { ok: true } };
      }
      const incoming = service.provideCallHierarchyIncomingCalls(root.file, root.selectionSpan.start);
      const outgoing = service.provideCallHierarchyOutgoingCalls(root.file, root.selectionSpan.start);
      const result = {
        target: { name: root.name, kind: root.kind, file: resolve(root.file) },
        incoming: incoming.map((c) => ({
          from: c.from.name,
          file: resolve(c.from.file),
          callCount: c.fromSpans.length,
        })),
        outgoing: outgoing.map((c) => ({
          to: c.to.name,
          file: resolve(c.to.file),
          callCount: c.fromSpans.length,
        })),
      };
      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        details: { ok: true, ...result },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "astFnBody",
    label: "Extract function body",
    description: "Extract the exact AST source text and line range of a named function, class, or method.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        file: { type: "string", description: "Source file path" },
        symbol: { type: "string", description: "Function, class, method, or interface name" },
      },
      required: ["file", "symbol"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const absFile = resolveScopedToolPath(activeCwd, params.file, { ctx, mode: "read" });
      const symbol = String(params.symbol).trim();
      const matches: Array<{ name: string; kind: string; startLine: number; endLine: number; code: string }> = [];

      let tsHandled = false;
      try {
        const { ts, program } = createWorkspaceTsContext(activeCwd, absFile);
        const sf = program.getSourceFile(absFile);
        if (sf) {
          tsHandled = true;
          const visit = (node: TS.Node): void => {
            const named = (node as { name?: TS.PropertyName }).name;
            const textName = named && ts.isIdentifier(named) ? named.text : undefined;
            if (textName === symbol && (
              ts.isFunctionDeclaration(node) ||
              ts.isMethodDeclaration(node) ||
              ts.isClassDeclaration(node) ||
              ts.isInterfaceDeclaration(node) ||
              ts.isTypeAliasDeclaration(node) ||
              ts.isVariableDeclaration(node)
            )) {
              const start = offsetToLineCol(sf, node.getStart(sf)).line;
              const end = offsetToLineCol(sf, node.getEnd()).line;
              matches.push({
                name: textName,
                kind: ts.SyntaxKind[node.kind] ?? "Declaration",
                startLine: start,
                endLine: end,
                code: node.getText(sf),
              });
            }
            ts.forEachChild(node, visit);
          };
          visit(sf);
        }
      } catch {
        // Fall through to tree-sitter multi-language extraction
      }

      if (!tsHandled) {
        const rawContent = await readFile(absFile, "utf8");
        const parsed = await parseCodeFile(activeCwd, absFile, rawContent);
        const allLines = rawContent.split(/\r?\n/);
        for (const sym of parsed.symbols) {
          if (sym.name !== symbol) continue;
          const startLine = Math.max(1, sym.line);
          const endLine = Math.max(startLine, sym.endLine ?? startLine);
          matches.push({
            name: sym.name,
            kind: sym.kind,
            startLine,
            endLine,
            code: allLines.slice(startLine - 1, endLine).join("\n"),
          });
        }
      }
      return {
        content: [
          {
            type: "text",
            text: matches.length
              ? matches.map((m) => `// ${absFile}:${m.startLine}-${m.endLine} (${m.kind})\n${m.code}`).join("\n\n")
              : `No AST declaration matching "${symbol}" in ${absFile}.`,
          },
        ],
        details: { ok: true, count: matches.length, matches },
      };
    },
  });
}
