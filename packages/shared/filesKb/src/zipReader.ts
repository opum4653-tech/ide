/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { inflateSync, unzipSync } from "fflate";
import type { ZipReader } from "./docPreview";

export interface ZipEntry {
  name: string;
  method: number;
  dataOffset: number;
  compressedSize: number;
}

export function listZipEntries(data: Uint8Array): ZipEntry[] {
  const entries: ZipEntry[] = [];
  let off = 0;
  const dv = makeDataView(data);
  while (off + 4 <= data.length) {
    const sig = dv.getUint32(off, true);
    if (sig !== 0x04034b50) break;
    if (off + 30 > data.length) break;
    const method = dv.getUint16(off + 8, true);
    const compressedSize = dv.getUint32(off + 18, true);
    const nameLen = dv.getUint16(off + 26, true);
    const extraLen = dv.getUint16(off + 28, true);
    const nameStart = off + 30;
    const nameEnd = nameStart + nameLen;
    if (nameEnd > data.length) break;
    const name = utf8Decode(data.subarray(nameStart, nameEnd));
    const dataOffset = nameEnd + extraLen;
    entries.push({ name, method, dataOffset, compressedSize });
    if (compressedSize === 0) break;
    off = dataOffset + compressedSize;
  }
  return entries;
}

export function extractEntry(data: Uint8Array, entry: ZipEntry): Uint8Array {
  const compressed = data.subarray(entry.dataOffset, entry.dataOffset + entry.compressedSize);
  if (entry.method === 0) return compressed;
  if (entry.method === 8) return inflateSync(compressed);
  throw new Error(`unsupported zip method: ${entry.method}`);
}

export function readZip(data: Uint8Array): Record<string, Uint8Array> {
  try {
    return unzipSync(data);
  } catch {
    const out: Record<string, Uint8Array> = {};
    for (const e of listZipEntries(data)) {
      try {
        out[e.name] = extractEntry(data, e);
      } catch {
        // skip unreadable entry
      }
    }
    return out;
  }
}

export function readZipFromBase64(base64: string): Record<string, Uint8Array> {
  return readZip(base64ToBytes(base64));
}

export function makeDocZipReader(files: Record<string, Uint8Array>): ZipReader {
  return {
    readText: (path) => {
      const bytes = files[path];
      return bytes ? utf8Decode(bytes) : null;
    },
    listEntries: () => Object.keys(files),
  };
}

export function makeDocZipReaderFromBytes(data: Uint8Array): ZipReader {
  return makeDocZipReader(readZip(data));
}

function utf8Decode(bytes: Uint8Array): string {
  return new TextDecoder("utf-8").decode(bytes);
}

function makeDataView(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function base64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/^data:[^;]*;base64,/, "").replace(/\s/g, "");
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
