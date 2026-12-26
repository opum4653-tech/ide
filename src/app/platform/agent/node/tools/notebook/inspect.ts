/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { readFile } from "node:fs/promises";
import { resolveActiveCwd, resolveToolPath } from "../fs/workspace/paths";
import { registerGuardedTool } from "../common/toolSafety";

export interface RawNotebookCell {
  id?: string;
  cell_type?: "code" | "markdown" | "raw" | string;
  source?: string | string[];
  execution_count?: number | null;
  metadata?: Record<string, unknown>;
  outputs?: Array<{
    output_type?: string;
    name?: string;
    text?: string | string[];
    ename?: string;
    evalue?: string;
    traceback?: string[];
    data?: Record<string, string | string[]>;
  }>;
}

export interface RawNotebookDoc {
  cells?: RawNotebookCell[];
  metadata?: {
    kernelspec?: { name?: string; display_name?: string; language?: string };
    language_info?: { name?: string };
  };
  nbformat?: number;
  nbformat_minor?: number;
}

export function cellSourceText(cell: RawNotebookCell): string {
  if (Array.isArray(cell.source)) return cell.source.join("");
  return typeof cell.source === "string" ? cell.source : "";
}

export function resolveCellId(cell: RawNotebookCell, index: number): string {
  if (typeof cell.id === "string" && cell.id.trim()) return cell.id.trim();
  const metaId = cell.metadata && typeof cell.metadata.id === "string" ? cell.metadata.id.trim() : "";
  return metaId || `cell-${index}`;
}

export async function parseNotebookFile(absPath: string): Promise<RawNotebookDoc> {
  const raw = await readFile(absPath, "utf8");
  const parsed = JSON.parse(raw) as RawNotebookDoc;
  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.cells)) {
    throw new Error(`Invalid .ipynb notebook format in ${absPath}`);
  }
  return parsed;
}

export function registerNotebookInspectTools(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "notebookSummary",
    label: "Notebook summary",
    description: "Inspect cell IDs, cell types, execution counts, and output MIME summaries of a Jupyter .ipynb notebook.",
    access: "readonly",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        filePath: { type: "string", description: "Path to the .ipynb file" },
      },
      required: ["filePath"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const absPath = resolveToolPath(resolveActiveCwd(baseCwd, ctx), params.filePath);
      const doc = await parseNotebookFile(absPath);
      const lang =
        doc.metadata?.language_info?.name ?? doc.metadata?.kernelspec?.language ?? "python";
      const cells = doc.cells ?? [];
      const lines = [`Notebook ${absPath} (language=${lang}, cells=${cells.length}):`];
      cells.forEach((cell, idx) => {
        const cid = resolveCellId(cell, idx);
        const src = cellSourceText(cell).split(/\r?\n/)[0]?.slice(0, 80) ?? "";
        const outputs = Array.isArray(cell.outputs) ? cell.outputs.length : 0;
        const execLabel = cell.cell_type === "code" ? ` [${cell.execution_count ?? " "}]` : "";
        lines.push(`- ${cid} (${cell.cell_type}${execLabel}, outputs=${outputs}): ${src}`);
      });
      return {
        content: [{ type: "text", text: lines.join("\n") }],
        details: { ok: true, path: absPath, language: lang, cellCount: cells.length },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "notebookCellOutput",
    label: "Read notebook cell output",
    description: "Read full stdout, rich text, error tracebacks, and PNG/JPEG images from a Jupyter notebook cell's outputs.",
    access: "readonly",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        filePath: { type: "string", description: "Path to the .ipynb file" },
        cellId: { type: "string", description: "Cell ID (or 'cell-N' 0-based fallback)" },
      },
      required: ["filePath", "cellId"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const absPath = resolveToolPath(resolveActiveCwd(baseCwd, ctx), params.filePath);
      const wantedId = String(params.cellId ?? "").trim();
      const doc = await parseNotebookFile(absPath);
      const cells = doc.cells ?? [];
      const idx = cells.findIndex((c, i) => resolveCellId(c, i) === wantedId);
      if (idx === -1) throw new Error(`Cell '${wantedId}' not found in ${absPath}.`);
      const outputs = cells[idx]?.outputs ?? [];
      if (outputs.length === 0) {
        return { content: [{ type: "text", text: `Cell ${wantedId} has no outputs.` }], details: { ok: true, count: 0 } };
      }

      const content: Array<{ type: "text"; text: string } | { type: "image"; data: string; mimeType: string }> = [];
      for (let i = 0; i < outputs.length; i += 1) {
        const out = outputs[i]!;
        if (out.text) {
          const t = Array.isArray(out.text) ? out.text.join("") : String(out.text);
          content.push({ type: "text", text: `[Output ${i} ${out.output_type ?? "stream"}]\n${t}` });
        } else if (out.output_type === "error") {
          const tb = (out.traceback ?? []).join("\n").replace(/\x1b\[[0-9;]*m/g, "");
          content.push({ type: "text", text: `[Output ${i} error] ${out.ename ?? "Error"}: ${out.evalue ?? ""}\n${tb}` });
        }
        if (out.data) {
          const png = out.data["image/png"];
          const jpg = out.data["image/jpeg"];
          if (png) {
            const b64 = (Array.isArray(png) ? png.join("") : png).replace(/\s+/g, "");
            content.push({ type: "text", text: `[Output ${i} image/png]` });
            content.push({ type: "image", data: b64, mimeType: "image/png" });
          } else if (jpg) {
            const b64 = (Array.isArray(jpg) ? jpg.join("") : jpg).replace(/\s+/g, "");
            content.push({ type: "text", text: `[Output ${i} image/jpeg]` });
            content.push({ type: "image", data: b64, mimeType: "image/jpeg" });
          } else if (out.data["text/plain"]) {
            const tp = Array.isArray(out.data["text/plain"])
              ? out.data["text/plain"].join("")
              : String(out.data["text/plain"]);
            content.push({ type: "text", text: `[Output ${i} text/plain]\n${tp}` });
          }
        }
      }
      if (content.length === 0) {
        content.push({ type: "text", text: `Cell ${wantedId} contains non-text outputs (${outputs.length}).` });
      }
      return { content, details: { ok: true, cellId: wantedId, count: outputs.length } };
    },
  });
}
