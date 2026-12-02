/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface TruncationOptions {
   
  maxChars: number;
   
  keepFirst: number;
   
  keepLast: number;
}

export interface TruncationResult {
  blocks: string[];
   
  totalChars: number;
   
  dropped: number;
   
  truncated: boolean;
}

export const DEFAULT_TRUNCATION_OPTIONS: TruncationOptions = Object.freeze({
  maxChars: 24_000,
  keepFirst: 4,
  keepLast: 4,
});

const TRUNCATION_MARKER = "<document-truncated";

const TRUNCATION_MARKER_TEMPLATE = (
  dropped: number,
  keptFirst: number,
  keptLast: number,
): string =>
  `\n\n<document-truncated dropped=${JSON.stringify(dropped)} ` +
  `keptFirst=${JSON.stringify(keptFirst)} keptLast=${JSON.stringify(keptLast)}>\n` +
  `中间 ${dropped} 个文档块已被截断，仅保留首 ${keptFirst} 块与末 ${keptLast} 块；` +
  `请不要引用未提供的段落。\n</document-truncated>`;

function isMarker(block: string): boolean {

  return block.includes(TRUNCATION_MARKER);
}

export function truncateDocumentBlocks(
  blocks: readonly string[],
  options: TruncationOptions,
): TruncationResult {
  const totalChars = blocks.join("").length;

  const realCount = blocks.filter((b) => !isMarker(b)).length;
  const keepable = options.keepFirst + options.keepLast;

  const emitMarker = options.keepFirst > 0 && options.keepLast > 0;
  if (
    realCount <= keepable ||
    totalChars <= options.maxChars - 256
  ) {
    return { blocks: blocks.slice(), totalChars, dropped: 0, truncated: false };
  }

  const head = blocks.slice(0, options.keepFirst);
  const tail = options.keepLast > 0 ? blocks.slice(-options.keepLast) : [];
  const dropped = realCount - head.length - tail.length;
  if (!emitMarker) {
    const next = [...head, ...tail];
    return {
      blocks: next,
      totalChars: next.join("").length,
      dropped,
      truncated: dropped > 0,
    };
  }
  const marker = TRUNCATION_MARKER_TEMPLATE(dropped, head.length, tail.length);
  const next = [...head, marker, ...tail];
  return {
    blocks: next,
    totalChars: next.join("").length,
    dropped,
    truncated: true,
  };
}
