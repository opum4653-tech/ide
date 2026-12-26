/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { withFileWriteLock } from "../fs/workspace/fileWriteQueue";
import { resolveActiveCwd, resolveToolPath } from "../fs/workspace/paths";
import { registerGuardedTool } from "../common/toolSafety";
import { parseNotebookFile, resolveCellId, type RawNotebookCell, type RawNotebookDoc } from "./inspect";

function toSourceLines(code: string | string[] | undefined): string[] {
  if (Array.isArray(code)) return code.map(String);
  if (typeof code !== "string" || code.length === 0) return [];
  return code.split(/(?<=\n)/);
}

export function registerNotebookEditTools(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "notebookCreate",
    label: "Create Jupyter notebook",
    description: "Create a new valid nbformat v4 Jupyter (.ipynb) notebook file with initial cells.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        filePath: { type: "string", description: "Target .ipynb file path" },
        language: { type: "string", description: "Kernel language (default 'python')" },
        cells: {
          type: "array",
          description: "Initial cells [{ cellType: 'markdown' | 'code', source: string }]",
          items: {
            type: "object",
            properties: {
              cellType: { type: "string", enum: ["markdown", "code"] },
              source: { type: "string" },
            },
            required: ["cellType", "source"],
          },
        },
      },
      required: ["filePath"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const absPath = resolveToolPath(resolveActiveCwd(baseCwd, ctx), params.filePath);
      const language = typeof params.language === "string" && params.language.trim() ? params.language.trim() : "python";
      const rawCells = Array.isArray(params.cells) ? params.cells : [];
      const cells: RawNotebookCell[] = rawCells.map((item) => {
        const obj = (item ?? {}) as Record<string, unknown>;
        const cellType = obj.cellType === "markdown" ? "markdown" : "code";
        return {
          id: randomUUID().slice(0, 8),
          cell_type: cellType,
          metadata: {},
          source: toSourceLines(String(obj.source ?? "")),
          ...(cellType === "code" ? { execution_count: null, outputs: [] } : {}),
        };
      });
      const doc: RawNotebookDoc = {
        cells,
        metadata: {
          kernelspec: { name: language === "python" ? "python3" : language, display_name: language, language },
          language_info: { name: language },
        },
        nbformat: 4,
        nbformat_minor: 5,
      };
      return withFileWriteLock(absPath, async () => {
        await mkdir(dirname(absPath), { recursive: true });
        const serialized = `${JSON.stringify(doc, null, 2)}\n`;
        await writeFile(absPath, serialized, "utf8");
        return {
          content: [{ type: "text", text: `Created Jupyter notebook ${absPath} with ${cells.length} cell(s).` }],
          details: {
            ok: true,
            path: absPath,
            cellCount: cells.length,
            diffs: [{ path: absPath, old: "", new: serialized, isNew: true }],
          },
        };
      });
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "notebookEdit",
    label: "Edit Jupyter notebook cell",
    description: "Edit, insert, or delete a cell in an existing .ipynb Jupyter notebook.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        filePath: { type: "string", description: "Target .ipynb file path" },
        cellId: { type: "string", description: "Target cell ID (or 'TOP' / 'BOTTOM' when inserting)" },
        editType: { type: "string", enum: ["edit", "insert", "delete"], description: "Operation kind" },
        newCode: { type: "string", description: "New source text for edit/insert" },
        language: { type: "string", description: "Optional cell language ('markdown' creates a markdown cell)" },
      },
      required: ["filePath", "cellId", "editType"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const absPath = resolveToolPath(resolveActiveCwd(baseCwd, ctx), params.filePath);
      const cellId = String(params.cellId ?? "").trim();
      const editType = String(params.editType ?? "edit");
      return withFileWriteLock(absPath, async () => {
        const prevText = await readFile(absPath, "utf8");
        const doc = await parseNotebookFile(absPath);
        const cells = [...(doc.cells ?? [])];
        const cellType = String(params.language ?? "").toLowerCase() === "markdown" ? "markdown" : "code";

        if (editType === "insert") {
          const createdId = randomUUID().slice(0, 8);
          const newCell: RawNotebookCell = {
            id: createdId,
            cell_type: cellType,
            metadata: {},
            source: toSourceLines(typeof params.newCode === "string" ? params.newCode : ""),
            ...(cellType === "code" ? { execution_count: null, outputs: [] } : {}),
          };
          if (cellId.toUpperCase() === "TOP") {
            cells.unshift(newCell);
          } else if (cellId.toUpperCase() === "BOTTOM") {
            cells.push(newCell);
          } else {
            const idx = cells.findIndex((c, i) => resolveCellId(c, i) === cellId);
            if (idx === -1) throw new Error(`Anchor cell '${cellId}' not found for insert.`);
            cells.splice(idx + 1, 0, newCell);
          }
          const nextDoc = { ...doc, cells };
          const nextText = `${JSON.stringify(nextDoc, null, 2)}\n`;
          await writeFile(absPath, nextText, "utf8");
          return {
            content: [{ type: "text", text: `Inserted ${cellType} cell '${createdId}' in ${absPath}.` }],
            details: { ok: true, path: absPath, cellId: createdId, diffs: [{ path: absPath, old: prevText, new: nextText, isNew: false }] },
          };
        }

        const idx = cells.findIndex((c, i) => resolveCellId(c, i) === cellId);
        if (idx === -1) throw new Error(`Cell '${cellId}' not found in ${absPath}.`);

        if (editType === "delete") {
          cells.splice(idx, 1);
        } else if (editType === "edit") {
          const existing = cells[idx]!;
          cells[idx] = {
            ...existing,
            source: toSourceLines(typeof params.newCode === "string" ? params.newCode : ""),
          };
        } else {
          throw new Error(`Unsupported editType '${editType}'. Expected 'edit', 'insert', or 'delete'.`);
        }

        const nextText = `${JSON.stringify({ ...doc, cells }, null, 2)}\n`;
        await writeFile(absPath, nextText, "utf8");
        return {
          content: [{ type: "text", text: `Applied '${editType}' to cell '${cellId}' in ${absPath}.` }],
          details: { ok: true, path: absPath, cellId, diffs: [{ path: absPath, old: prevText, new: nextText, isNew: false }] },
        };
      });
    },
  });
}
