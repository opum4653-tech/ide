/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, extname, join, relative, resolve } from "node:path";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import * as XLSX from "xlsx";
import { extractDocxTextByParagraph } from "../../hostModules/documents/docxTextExtractor";
import { extractPdfTextByPage } from "../../hostModules/documents/pdfTextExtractor";
import { registerGuardedTool } from "../toolSafety";
import { isWithinRoot, resolveToolPath } from "./paths";

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC32_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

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
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const raw = Buffer.from(entry.data);
    const compressed = deflateRawSync(raw);
    const crc = crc32(raw);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);
    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);
    centralParts.push(centralHeader, nameBuf);

    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

function decodeZipArchive(bytes: Buffer): Array<{ name: string; data: Buffer }> {
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i -= 1) {
    if (bytes.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error("Invalid ZIP archive: EOCD header not found");
  const entryCount = bytes.readUInt16LE(eocdOffset + 10);
  let cdOffset = bytes.readUInt32LE(eocdOffset + 16);
  const results: Array<{ name: string; data: Buffer }> = [];

  for (let i = 0; i < entryCount; i += 1) {
    if (bytes.readUInt32LE(cdOffset) !== 0x02014b50) {
      throw new Error("Invalid ZIP central directory entry");
    }
    const method = bytes.readUInt16LE(cdOffset + 10);
    const compressedSize = bytes.readUInt32LE(cdOffset + 20);
    const nameLen = bytes.readUInt16LE(cdOffset + 28);
    const extraLen = bytes.readUInt16LE(cdOffset + 30);
    const commentLen = bytes.readUInt16LE(cdOffset + 32);
    const localOffset = bytes.readUInt32LE(cdOffset + 42);
    const name = bytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen).toString("utf8");
    cdOffset += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith("/")) continue;
    const localNameLen = bytes.readUInt16LE(localOffset + 26);
    const localExtraLen = bytes.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const compressed = bytes.subarray(dataStart, dataStart + compressedSize);
    const data = method === 0 ? Buffer.from(compressed) : method === 8 ? inflateRawSync(compressed) : null;
    if (!data) throw new Error(`Unsupported ZIP compression method ${method} for ${name}`);
    results.push({ name, data });
  }
  return results;
}

export function registerFsArchiveDocTools(pi: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(pi, {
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
    execute: async (_id, params) => {
      const sourceList = Array.isArray(params.sources) ? params.sources.map((s) => resolveToolPath(baseCwd, s)) : [];
      if (sourceList.length === 0) throw new Error("'sources' must contain at least one path");
      const outPath = resolveToolPath(baseCwd, params.outputPath);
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

  registerGuardedTool(pi, {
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
    execute: async (_id, params) => {
      const archivePath = resolveToolPath(baseCwd, params.archivePath);
      const destDir = resolveToolPath(baseCwd, params.destinationDir);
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

  registerGuardedTool(pi, {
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
    execute: async (_id, params) => {
      const absPath = resolveToolPath(baseCwd, params.path);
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
