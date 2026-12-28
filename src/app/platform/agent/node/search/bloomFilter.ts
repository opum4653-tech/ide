/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

const MAGIC_BLMF = 0x464d4c42; // "BLMF" LE
const HEADER_BYTES = 24;

// Standard IEEE 802.3 CRC-32 lookup table
const CRC_TABLE = (() => {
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

export function computeCrc32(buf: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buf[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function fmix32(h: number): number {
  let x = h >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}

function hashUint32Pair(key: number): [number, number] {
  const h1 = fmix32(key ^ 0x811c9dc5);
  const h2 = fmix32(key ^ 0x9e3779b9) | 1;
  return [h1, h2 >>> 0];
}

function hashStringPair(text: string): [number, number] {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return [fmix32(h1), (fmix32(h2) | 1) >>> 0];
}

/**
 * Strict negative-skip-only Bloom filter backed by CRC-32 checksummed binary encoding.
 * False positives MUST resolve against authoritative disk metadata; corruption/missing
 * returns null from deserialize so callers fall back transparently to exact lookup.
 */
export class BinaryBloomFilter {
  public readonly bitCount: number;
  public readonly hashCount: number;
  public readonly itemCount: number;
  private readonly bits: Uint8Array;

  constructor(expectedItems: number, bitsPerItem = 10, hashCount = 7) {
    const safeItems = Math.max(16, Math.floor(expectedItems));
    const rawBits = Math.max(128, safeItems * Math.max(4, Math.floor(bitsPerItem)));
    const byteLen = Math.ceil(rawBits / 8);
    this.bitCount = byteLen * 8;
    this.hashCount = Math.max(2, Math.min(12, hashCount));
    this.itemCount = expectedItems;
    this.bits = new Uint8Array(byteLen);
  }

  private constructorFromParts(
    bitCount: number,
    hashCount: number,
    itemCount: number,
    bits: Uint8Array,
  ): void {
    Object.assign(this, { bitCount, hashCount, itemCount, bits });
  }

  static createFromBits(bitCount: number, hashCount: number, itemCount: number, bits: Uint8Array): BinaryBloomFilter {
    const f = new BinaryBloomFilter(1);
    f.constructorFromParts(bitCount, hashCount, itemCount, bits);
    return f;
  }

  byteLength(): number {
    return HEADER_BYTES + this.bits.byteLength;
  }

  addUint32(key: number): void {
    const [h1, h2] = hashUint32Pair(key);
    for (let i = 0; i < this.hashCount; i += 1) {
      const bit = (h1 + Math.imul(i, h2)) >>> 0;
      const idx = bit % this.bitCount;
      this.bits[idx >>> 3]! |= 1 << (idx & 7);
    }
  }

  mightContainUint32(key: number): boolean {
    const [h1, h2] = hashUint32Pair(key);
    for (let i = 0; i < this.hashCount; i += 1) {
      const bit = (h1 + Math.imul(i, h2)) >>> 0;
      const idx = bit % this.bitCount;
      if ((this.bits[idx >>> 3]! & (1 << (idx & 7))) === 0) {
        return false;
      }
    }
    return true;
  }

  addString(value: string): void {
    const [h1, h2] = hashStringPair(value);
    for (let i = 0; i < this.hashCount; i += 1) {
      const bit = (h1 + Math.imul(i, h2)) >>> 0;
      const idx = bit % this.bitCount;
      this.bits[idx >>> 3]! |= 1 << (idx & 7);
    }
  }

  mightContainString(value: string): boolean {
    const [h1, h2] = hashStringPair(value);
    for (let i = 0; i < this.hashCount; i += 1) {
      const bit = (h1 + Math.imul(i, h2)) >>> 0;
      const idx = bit % this.bitCount;
      if ((this.bits[idx >>> 3]! & (1 << (idx & 7))) === 0) {
        return false;
      }
    }
    return true;
  }

  serialize(): Buffer {
    const out = Buffer.allocUnsafe(HEADER_BYTES + this.bits.byteLength);
    out.writeUInt32LE(MAGIC_BLMF, 0);
    out.writeUInt32LE(1, 4);
    out.writeUInt32LE(this.bitCount >>> 0, 8);
    out.writeUInt32LE(this.hashCount >>> 0, 12);
    out.writeUInt32LE(this.itemCount >>> 0, 16);
    out.writeUInt32LE(computeCrc32(this.bits), 20);
    Buffer.from(this.bits.buffer, this.bits.byteOffset, this.bits.byteLength).copy(out, HEADER_BYTES);
    return out;
  }

  static deserialize(buf: Buffer): BinaryBloomFilter | null {
    if (buf.length < HEADER_BYTES) return null;
    if (buf.readUInt32LE(0) !== MAGIC_BLMF || buf.readUInt32LE(4) !== 1) return null;
    const bitCount = buf.readUInt32LE(8);
    const hashCount = buf.readUInt32LE(12);
    const itemCount = buf.readUInt32LE(16);
    const expectedCrc = buf.readUInt32LE(20);
    const expectedBytes = Math.ceil(bitCount / 8);
    if (bitCount === 0 || hashCount === 0 || buf.length !== HEADER_BYTES + expectedBytes) {
      return null;
    }
    const bitSlice = buf.subarray(HEADER_BYTES);
    if (computeCrc32(bitSlice) !== expectedCrc) {
      return null;
    }
    return BinaryBloomFilter.createFromBits(bitCount, hashCount, itemCount, new Uint8Array(bitSlice));
  }
}
