/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { deflateRawSync, inflateRawSync } from "node:zlib";

export interface DocxExtractedPage {
   
  index: number;
   
  text: string;
}

interface LocalFileHeader {
  readonly name: string;
  readonly method: number;  
  readonly dataOffset: number;
  readonly compressedSize: number;
}

function listZipEntries(bytes: Uint8Array): LocalFileHeader[] {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: LocalFileHeader[] = [];
  let off = 0;
  while (off + 30 <= bytes.length) {
    const sig = dv.getUint32(off, true);
    if (sig !== 0x04034b50) break;
    const method = dv.getUint16(off + 8, true);
    const compressedSize = dv.getUint32(off + 18, true);
    const nameLen = dv.getUint16(off + 26, true);
    const extraLen = dv.getUint16(off + 28, true);
    const nameStart = off + 30;
    const nameEnd = nameStart + nameLen;
    if (nameEnd > bytes.length) break;
    const name = new TextDecoder("utf-8").decode(bytes.subarray(nameStart, nameEnd));
    out.push({
      name,
      method,
      dataOffset: nameEnd + extraLen,
      compressedSize,
    });
    if (compressedSize === 0) break;
    off = nameEnd + extraLen + compressedSize;
  }
  return out;
}

function extractEntry(bytes: Uint8Array, entry: LocalFileHeader): Uint8Array {
  const compressed = bytes.subarray(
    entry.dataOffset,
    entry.dataOffset + entry.compressedSize,
  );
  if (entry.method === 0) return new Uint8Array(compressed);
  if (entry.method === 8) {
    return new Uint8Array(inflateRawSync(compressed));
  }
  throw new Error(`unsupported zip method ${entry.method}`);
}

function extractDocxParagraphs(xml: string): DocxExtractedPage[] {
  const out: DocxExtractedPage[] = [];
  const paraRe = /<w:p[\s>]/g;
  const textRe = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g;
  const starts: number[] = [];
  let m: RegExpExecArray | null;
  while ((m = paraRe.exec(xml)) !== null) starts.push(m.index);
  starts.push(xml.length);
  for (let i = 0; i < starts.length - 1; i += 1) {
    const seg = xml.slice(starts[i], starts[i + 1]);
    let paragraph = "";
    textRe.lastIndex = 0;
    let tm: RegExpExecArray | null;
    while ((tm = textRe.exec(seg)) !== null) {
      paragraph += decodeXmlEntities(tm[1]);
    }
    paragraph = paragraph.replace(/\s+/gu, " ").trim();
    if (paragraph) out.push({ index: out.length, text: paragraph });
  }
  return out;
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

export async function extractDocxTextByParagraph(
  bytes: Uint8Array,
): Promise<DocxExtractedPage[]> {
  const entries = listZipEntries(bytes);
  const documentEntry = entries.find((entry) => entry.name === "word/document.xml");
  if (!documentEntry) {
    throw new Error("docx: word/document.xml not found");
  }
  const inflated = extractEntry(bytes, documentEntry);
  const xml = new TextDecoder("utf-8").decode(inflated);
  return extractDocxParagraphs(xml);
}

export function buildDocxZipForTest(documentXml: string): Uint8Array {
  const name = Buffer.from("word/document.xml", "utf-8");
  const content = Buffer.from(documentXml, "utf-8");
  const compressed = deflateRawSync(content);
  const localHeader = Buffer.alloc(30);
  localHeader.writeUInt32LE(0x04034b50, 0);  
  localHeader.writeUInt16LE(20, 4);  
  localHeader.writeUInt16LE(0, 6);  
  localHeader.writeUInt16LE(8, 8);  
  localHeader.writeUInt16LE(0, 10);  
  localHeader.writeUInt16LE(0, 12);  
  localHeader.writeUInt32LE(0, 14);  
  localHeader.writeUInt32LE(compressed.length, 18);  
  localHeader.writeUInt32LE(content.length, 22);  
  localHeader.writeUInt16LE(name.length, 26);
  localHeader.writeUInt16LE(0, 28);  
  return new Uint8Array(Buffer.concat([localHeader, name, compressed]));
}
