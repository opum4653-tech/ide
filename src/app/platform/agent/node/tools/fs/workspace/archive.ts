/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { unzipSync, zipSync } from "fflate";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, extname, join, relative, resolve } from "node:path";
import * as XLSX from "xlsx";
import { extractDocxTextByParagraph } from "../../../../../../code/electronMain/host/context/documents/docxTextExtractor";
import { extractPdfTextByPage } from "../../../../../../code/electronMain/host/context/documents/pdfTextExtractor";
import { registerGuardedTool } from "../../common/toolSafety";
import { isWithinRoot, resolveActiveCwd, resolveToolPath } from "./paths";

const MAX_ZIP_ENTRY_BYTES = 64 * 1024 * 1024;
const MAX_ZIP_TOTAL_BYTES = 256 * 1024 * 1024;

async function collectFilesForZip(inputPaths: readonly string[]): Promise<Array<{ absPath: string; archiveName: string }>> {
  const items: Array<{ absPath: string; archiveName: string }> = [];
  async function walk(absPath: string, relBase: string): Promise<void> {
    const st = await stat(absPath);
    if (st.isDirectory()) {
      const entries = await readdir(absPath, { withFileTypes: true });
      for (const entry of entries) {
        await walk(join(absPath, entry.name), `${relBase}/${entry.name}`);
      }
    } else if (st.isFile()) {
      items.push({ absPath, archiveName: relBase.replace(/\\/g, "/").replace(/^\/+/, "") });
    }
  }
  for (const abs of inputPaths) {
    const baseName = abs.split(/[\\/]/).filter(Boolean).pop() ?? "file";
    await walk(abs, baseName);
  }
  return items;
}

function encodeZipArchive(entries: ReadonlyArray<{ name: string; data: Uint8Array }>): Buffer {
  const archiveMap: Record<string, Uint8Array> = Object.create(null);
  for (const entry of entries) {
    archiveMap[entry.name] = entry.data;
  }
  return Buffer.from(zipSync(archiveMap));
}

function decodeZipArchive(bytes: Buffer): Array<{ name: string; data: Buffer }> {
  let totalBytes = 0;
  const unpacked = unzipSync(new Uint8Array(bytes), {
    filter(file) {
      if (file.name.endsWith("/")) return false;
      if (file.originalSize > MAX_ZIP_ENTRY_BYTES) {
        throw new Error(`ZIP entry exceeds size limit (${file.originalSize} bytes): ${file.name}`);
      }
      totalBytes += file.originalSize;
      if (totalBytes > MAX_ZIP_TOTAL_BYTES) {
        throw new Error(`ZIP archive total extracted size exceeds limit (${MAX_ZIP_TOTAL_BYTES} bytes)`);
      }
      return true;
    },
  });
  return Object.entries(unpacked).map(([name, data]) => ({
    name,
    data: Buffer.from(data),
  }));
}

export function registerFsArchiveDocTools(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "zipCreate",
    label: "Create ZIP archive",
    description: "Package workspace files or directories into a standard .zip archive.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        sources: { type: "array", items: { type: "string" }, description: "Source files/directories to include" },
        outputPath: { type: "string", description: "Output .zip file path" },
      },
      required: ["sources", "outputPath"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const sourceList = Array.isArray(params.sources) ? params.sources.map((s) => resolveToolPath(activeCwd, s)) : [];
      if (sourceList.length === 0) throw new Error("'sources' must contain at least one path");
      const outPath = resolveToolPath(activeCwd, params.outputPath);
      const collected = await collectFilesForZip(sourceList);
      const entries = await Promise.all(
        collected.map(async (item) => ({
          name: item.archiveName,
          data: new Uint8Array(await readFile(item.absPath)),
        })),
      );
      const zipBuffer = encodeZipArchive(entries);
      await mkdir(dirname(outPath), { recursive: true });
      await writeFile(outPath, zipBuffer);
      return {
        content: [{ type: "text", text: `Created ZIP ${outPath} (${entries.length} files, ${zipBuffer.length} bytes)` }],
        details: { ok: true, outputPath: outPath, fileCount: entries.length, bytes: zipBuffer.length },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "zipExtract",
    label: "Extract ZIP archive",
    description: "Extract a .zip archive into a target directory with zip-slip traversal protection.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        archivePath: { type: "string", description: "Path to .zip file" },
        destinationDir: { type: "string", description: "Destination extraction directory" },
      },
      required: ["archivePath", "destinationDir"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const archivePath = resolveToolPath(activeCwd, params.archivePath);
      const destDir = resolveToolPath(activeCwd, params.destinationDir);
      const raw = await readFile(archivePath);
      const entries = decodeZipArchive(raw);
      await mkdir(destDir, { recursive: true });
      const extracted: string[] = [];
      for (const entry of entries) {
        const safeTarget = resolve(destDir, entry.name);
        if (!isWithinRoot(destDir, safeTarget)) {
          throw new Error(`Unsafe ZIP entry blocked (zip-slip): ${entry.name}`);
        }
        await mkdir(dirname(safeTarget), { recursive: true });
        await writeFile(safeTarget, entry.data);
        extracted.push(relative(destDir, safeTarget));
      }
      return {
        content: [{ type: "text", text: `Extracted ${extracted.length} file(s) to ${destDir}` }],
        details: { ok: true, destinationDir: destDir, files: extracted },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "docRead",
    label: "Extract document text",
    description: "Extract structured text or sheets from PDF (.pdf), Word (.docx), or Excel/CSV (.xlsx/.xls/.csv) files.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Document file path" },
        maxPagesOrSheets: { type: "number", description: "Optional limit for PDF pages or workbook sheets" },
      },
      required: ["path"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const absPath = resolveToolPath(resolveActiveCwd(baseCwd, ctx), params.path);
      const ext = extname(absPath).toLowerCase();
      const raw = await readFile(absPath);
      const limit = Math.max(1, Number(params.maxPagesOrSheets ?? 50));

      if (ext === ".pdf") {
        const pages = await extractPdfTextByPage(new Uint8Array(raw));
        const slice = pages.slice(0, limit);
        const body = slice.map((text, idx) => `## Page ${idx + 1}\n${text}`).join("\n\n");
        return {
          content: [{ type: "text", text: body || "(no selectable text in PDF)" }],
          details: { ok: true, kind: "pdf", totalPages: pages.length, returnedPages: slice.length },
        };
      }
      if (ext === ".docx") {
        const paragraphs = await extractDocxTextByParagraph(new Uint8Array(raw));
        const text = paragraphs.map((p) => p.text).join("\n\n");
        return {
          content: [{ type: "text", text: text || "(empty DOCX document)" }],
          details: { ok: true, kind: "docx", paragraphCount: paragraphs.length },
        };
      }
      if (ext === ".xlsx" || ext === ".xls" || ext === ".csv") {
        const wb = XLSX.read(raw, { type: "buffer" });
        const sheetNames = wb.SheetNames.slice(0, limit);
        const sections = sheetNames.map((name) => {
          const csv = XLSX.utils.sheet_to_csv(wb.Sheets[name]!);
          return `## Sheet: ${name}\n${csv}`;
        });
        return {
          content: [{ type: "text", text: sections.join("\n\n") || "(empty workbook)" }],
          details: { ok: true, kind: "spreadsheet", sheetNames: wb.SheetNames },
        };
      }
      throw new Error(`Unsupported document format "${ext}". Supported: .pdf, .docx, .xlsx, .xls, .csv`);
    },
  });
}
