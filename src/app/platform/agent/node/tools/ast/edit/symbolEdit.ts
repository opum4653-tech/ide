/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Clean-room TypeScript AST symbol editing implementation built on the TypeScript Compiler API
 *  and App's `withFileWriteLock` / `resolveToolPath` primitives.
 *--------------------------------------------------------------------------------------------*/

import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type * as TS from "typescript";
import { withFileWriteLock } from "../../fs/workspace/fileWriteQueue";
import { resolveActiveCwd, resolveToolPath } from "../../fs/workspace/paths";
import { registerGuardedTool } from "../../common/toolSafety";

const _require = createRequire(import.meta.url);
const ts = _require("typescript") as typeof TS;

function getDeclName(node: TS.Node): string | null {
  if (
    ts.isFunctionDeclaration(node) ||
    ts.isClassDeclaration(node) ||
    ts.isInterfaceDeclaration(node) ||
    ts.isTypeAliasDeclaration(node) ||
    ts.isEnumDeclaration(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isPropertyDeclaration(node)
  ) {
    return node.name && ts.isIdentifier(node.name) ? node.name.text : null;
  }
  if (ts.isVariableStatement(node)) {
    const decl = node.declarationList.declarations[0];
    return decl && ts.isIdentifier(decl.name) ? decl.name.text : null;
  }
  return null;
}

function findSymbolNode(sf: TS.SourceFile, namePath: string): TS.Node | null {
  const segments = namePath
    .split("/")
    .map((s) => s.trim())
    .filter(Boolean);
  if (segments.length === 0) return null;

  const visit = (container: TS.Node, depth: number): TS.Node | null => {
    const target = segments[depth]!;
    let found: TS.Node | null = null;
    ts.forEachChild(container, (child) => {
      if (found) return;
      const name = getDeclName(child);
      if (name === target) {
        if (depth === segments.length - 1) {
          found = child;
          return;
        }
        found = visit(child, depth + 1);
        return;
      }
      if (depth === 0) {
        const nested = visit(child, 0);
        if (nested) found = nested;
      }
    });
    return found;
  };

  return visit(sf, 0);
}

export function registerAstSymbolEditTools(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "astReplaceSymbolBody",
    label: "Replace Symbol Body",
    description:
      "Replace the complete declaration/body of a named symbol (e.g. 'MyClass/myMethod' or 'myFunction') safely by AST boundaries.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        file: { type: "string", description: "Target TypeScript/JavaScript file path" },
        namePath: { type: "string", description: "Symbol name or 'Container/member' path" },
        newBody: { type: "string", description: "Complete replacement code for the symbol" },
      },
      required: ["file", "namePath", "newBody"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const abs = resolveToolPath(resolveActiveCwd(baseCwd, ctx), params.file);
      const namePath = String(params.namePath ?? "").trim();
      const newBody = String(params.newBody ?? "");

      return withFileWriteLock(abs, async () => {
        const source = await readFile(abs, "utf8");
        const sf = ts.createSourceFile(abs, source, ts.ScriptTarget.Latest, true);
        const node = findSymbolNode(sf, namePath);
        if (!node) {
          throw new Error(`Symbol '${namePath}' not found in ${params.file}`);
        }
        const start = node.getStart(sf);
        const end = node.getEnd();
        const updated = source.slice(0, start) + newBody + source.slice(end);
        await writeFile(abs, updated, "utf8");
        return {
          content: [{ type: "text", text: `Replaced symbol '${namePath}' in ${params.file}` }],
          details: { ok: true, file: abs, namePath, start, end },
        };
      });
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "astInsertAfterSymbol",
    label: "Insert After Symbol",
    description: "Insert code immediately after a named symbol declaration in a TypeScript/JavaScript file.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        file: { type: "string", description: "Target TypeScript/JavaScript file path" },
        namePath: { type: "string", description: "Symbol name or 'Container/member' path" },
        code: { type: "string", description: "Code snippet to insert after the symbol" },
      },
      required: ["file", "namePath", "code"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const abs = resolveToolPath(resolveActiveCwd(baseCwd, ctx), params.file);
      const namePath = String(params.namePath ?? "").trim();
      const code = String(params.code ?? "");

      return withFileWriteLock(abs, async () => {
        const source = await readFile(abs, "utf8");
        const sf = ts.createSourceFile(abs, source, ts.ScriptTarget.Latest, true);
        const node = findSymbolNode(sf, namePath);
        if (!node) {
          throw new Error(`Symbol '${namePath}' not found in ${params.file}`);
        }
        const end = node.getEnd();
        const updated = `${source.slice(0, end)}\n${code}${source.slice(end)}`;
        await writeFile(abs, updated, "utf8");
        return {
          content: [{ type: "text", text: `Inserted code after '${namePath}' in ${params.file}` }],
          details: { ok: true, file: abs, namePath, offset: end },
        };
      });
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "astInsertBeforeSymbol",
    label: "Insert Before Symbol",
    description: "Insert code immediately before a named symbol declaration in a TypeScript/JavaScript file.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        file: { type: "string", description: "Target TypeScript/JavaScript file path" },
        namePath: { type: "string", description: "Symbol name or 'Container/member' path" },
        code: { type: "string", description: "Code snippet to insert before the symbol" },
      },
      required: ["file", "namePath", "code"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const abs = resolveToolPath(resolveActiveCwd(baseCwd, ctx), params.file);
      const namePath = String(params.namePath ?? "").trim();
      const code = String(params.code ?? "");

      return withFileWriteLock(abs, async () => {
        const source = await readFile(abs, "utf8");
        const sf = ts.createSourceFile(abs, source, ts.ScriptTarget.Latest, true);
        const node = findSymbolNode(sf, namePath);
        if (!node) {
          throw new Error(`Symbol '${namePath}' not found in ${params.file}`);
        }
        const start = node.getStart(sf);
        const updated = `${source.slice(0, start)}${code}\n${source.slice(start)}`;
        await writeFile(abs, updated, "utf8");
        return {
          content: [{ type: "text", text: `Inserted code before '${namePath}' in ${params.file}` }],
          details: { ok: true, file: abs, namePath, offset: start },
        };
      });
    },
  });
}
