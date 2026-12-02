/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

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
  if (entry.method === 8) return inflate(compressed);  
  throw new Error(`unsupported zip method: ${entry.method}`);
}

export function readZip(data: Uint8Array): Record<string, Uint8Array> {
  const out: Record<string, Uint8Array> = {};
  for (const e of listZipEntries(data)) {
    try {
      out[e.name] = extractEntry(data, e);
    } catch {
       
    }
  }
  return out;
}

export function readZipFromBase64(base64: string): Record<string, Uint8Array> {
  return readZip(base64ToBytes(base64));
}

import type { ZipReader } from "./docPreview";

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

function inflate(data: Uint8Array): Uint8Array {
  const bs = new BitStream(data);
  const out: number[] = [];
   
  let bfinal = 0;
  while (!bfinal) {
    bfinal = bs.readBits(1);
    const btype = bs.readBits(2);
    if (btype === 0) {
       
      bs.alignToByte();
      const len = bs.readAlignedUint16();
      const nlen = bs.readAlignedUint16();
      void nlen;  
      for (let i = 0; i < len; i++) out.push(bs.readAlignedByte());
    } else if (btype === 1) {
      inflateBlock(bs, out, FIXED_LIT_TREE, FIXED_DIST_TREE);
    } else if (btype === 2) {
      const { lit, dist } = readDynamicTrees(bs);
      inflateBlock(bs, out, lit, dist);
    } else {
      throw new Error("invalid deflate block type 3");
    }
  }
  return new Uint8Array(out);
}

class BitStream {
  data: Uint8Array;
  pos = 0;  
  bitBuf = 0;
  bitCount = 0;
  constructor(data: Uint8Array) {
    this.data = data;
  }

  readBits(n: number): number {
    while (this.bitCount < n) {
      if (this.pos >> 3 >= this.data.length) throw new Error("deflate: unexpected EOF");
      this.bitBuf |= this.data[this.pos >> 3] << this.bitCount;
      this.pos += 8;
      this.bitCount += 8;
    }
    const val = this.bitBuf & ((1 << n) - 1);
    this.bitBuf >>= n;
    this.bitCount -= n;
    return val;
  }
  alignToByte() {
     
    const consumed = this.bitCount;

    this.bitBuf = 0;
    this.bitCount = 0;
    void consumed;
  }
  readAlignedByte(): number {
    const v = this.data[this.pos >> 3];
    this.pos += 8;
    return v;
  }
  readAlignedUint16(): number {
    const lo = this.readAlignedByte();
    const hi = this.readAlignedByte();
    return lo | (hi << 8);
  }
}

interface HuffTree {
   
  counts: number[];  
  symbols: number[];  
}

function buildHuffTree(lengths: number[]): HuffTree {
  const MAX = 16;
  const counts = new Array(MAX).fill(0);
  for (const l of lengths) counts[l]++;
  counts[0] = 0;
  const offsets: number[] = new Array(MAX).fill(0);
  for (let i = 1; i < MAX; i++) offsets[i] = offsets[i - 1] + counts[i - 1];
  const symbols: number[] = new Array(lengths.length).fill(0);
  for (let sym = 0; sym < lengths.length; sym++) {
    if (lengths[sym] !== 0) symbols[offsets[lengths[sym]]++] = sym;
  }
  return { counts, symbols };
}

function decodeHuff(bs: BitStream, tree: HuffTree): number {
   
  let code = 0;
  let first = 0;
  let index = 0;
  for (let len = 1; len < 16; len++) {
    code = (code << 1) | bs.readBits(1);
    const count = tree.counts[len];
    if (code - first < count) return tree.symbols[index + (code - first)];
    index += count;
    first = (first + count) << 1;
  }
  throw new Error("deflate: invalid huffman code");
}

const FIXED_LIT_TREE = buildHuffTree(fixedLitLengths());
const FIXED_DIST_TREE = buildHuffTree(new Array(32).fill(5));
function fixedLitLengths(): number[] {
  const l = new Array(288);
  for (let i = 0; i < 144; i++) l[i] = 8;
  for (let i = 144; i < 256; i++) l[i] = 9;
  for (let i = 256; i < 280; i++) l[i] = 7;
  for (let i = 280; i < 288; i++) l[i] = 8;
  return l;
}

const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CODE_LEN_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

const CODE_LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 3, 7];
const CODE_LEN_BASE = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 3, 11];

function inflateBlock(bs: BitStream, out: number[], lit: HuffTree, dist: HuffTree) {
  for (;;) {
    const sym = decodeHuff(bs, lit);
    if (sym < 256) {
      out.push(sym);
    } else if (sym === 256) {
      return;  
    } else {
      const li = sym - 257;
      const length = LEN_BASE[li] + (LEN_EXTRA[li] ? bs.readBits(LEN_EXTRA[li]) : 0);
      const dsym = decodeHuff(bs, dist);
      const distance = DIST_BASE[dsym] + (DIST_EXTRA[dsym] ? bs.readBits(DIST_EXTRA[dsym]) : 0);
      const start = out.length - distance;
      if (start < 0) throw new Error("deflate: invalid back-reference (distance exceeds output length)");
      for (let i = 0; i < length; i++) out.push(out[start + i]);
    }
  }
}

function readDynamicTrees(bs: BitStream): { lit: HuffTree; dist: HuffTree } {
  const hlit = bs.readBits(5) + 257;
  const hdist = bs.readBits(5) + 1;
  const hclen = bs.readBits(4) + 4;
  const codeLenLengths = new Array(19).fill(0);
  for (let i = 0; i < hclen; i++) codeLenLengths[CODE_LEN_ORDER[i]] = bs.readBits(3);
  const codeLenTree = buildHuffTree(codeLenLengths);
  const lengths: number[] = [];
  while (lengths.length < hlit + hdist) {
    const sym = decodeHuff(bs, codeLenTree);
    if (sym < 16) {
      lengths.push(sym);
    } else if (sym === 16) {
      const rep = bs.readBits(CODE_LEN_EXTRA[16]) + CODE_LEN_BASE[16];
      const prev = lengths[lengths.length - 1] ?? 0;
      for (let i = 0; i < rep; i++) lengths.push(prev);
    } else if (sym === 17) {
      const rep = bs.readBits(CODE_LEN_EXTRA[17]) + CODE_LEN_BASE[17];
      for (let i = 0; i < rep; i++) lengths.push(0);
    } else if (sym === 18) {
      const rep = bs.readBits(CODE_LEN_EXTRA[18]) + CODE_LEN_BASE[18];
      for (let i = 0; i < rep; i++) lengths.push(0);
    }
  }
  const litLengths = lengths.slice(0, hlit);
  const distLengths = lengths.slice(hlit, hlit + hdist);
  return { lit: buildHuffTree(litLengths), dist: buildHuffTree(distLengths) };
}
