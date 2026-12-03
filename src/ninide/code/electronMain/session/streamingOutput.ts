/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

const DEFAULT_STREAMING_TAIL_BYTES = 16 * 1024;
const TRUNCATION_BANNER = "... [streaming output tail truncated]\n";

function sliceUtf8Tail(text: string, maxBytes: number): string {
  if (Buffer.byteLength(text, "utf8") <= maxBytes) {
    return text;
  }
  const budget = Math.max(512, maxBytes - Buffer.byteLength(TRUNCATION_BANNER, "utf8"));
  const buf = Buffer.from(text, "utf8");
  let start = Math.max(0, buf.length - budget);
  while (start < buf.length && (buf[start]! & 0xc0) === 0x80) {
    start += 1;
  }
  const sliced = buf.subarray(start).toString("utf8");
  const nlIdx = sliced.indexOf("\n");
  const cleanTail = nlIdx > 0 && nlIdx < 240 ? sliced.slice(nlIdx + 1) : sliced;
  return `${TRUNCATION_BANNER}${cleanTail}`;
}

export function clampStreamingToolOutput(
  partialResult: unknown,
  maxBytes = DEFAULT_STREAMING_TAIL_BYTES,
): unknown {
  if (partialResult === undefined || partialResult === null) {
    return partialResult;
  }
  if (typeof partialResult === "string") {
    return sliceUtf8Tail(partialResult, maxBytes);
  }
  if (typeof partialResult !== "object") {
    return partialResult;
  }

  try {
    const serialized = JSON.stringify(partialResult);
    if (!serialized || Buffer.byteLength(serialized, "utf8") <= maxBytes) {
      return partialResult;
    }
  } catch {
    return sliceUtf8Tail(String(partialResult), maxBytes);
  }

  if (Array.isArray(partialResult)) {
    const kept: unknown[] = [];
    let used = 2;
    for (let i = partialResult.length - 1; i >= 0; i -= 1) {
      const clampedItem = clampStreamingToolOutput(partialResult[i], Math.max(1024, Math.floor(maxBytes / 2)));
      const itemBytes = Buffer.byteLength(JSON.stringify(clampedItem) ?? "null", "utf8") + 1;
      if (kept.length > 0 && used + itemBytes > maxBytes) {
        break;
      }
      kept.unshift(clampedItem);
      used += itemBytes;
    }
    return kept;
  }

  const record = partialResult as Record<string, unknown>;
  const out: Record<string, unknown> = { truncated: true };
  if (Array.isArray(record.content)) {
    const perPartBudget = Math.max(1024, Math.floor(maxBytes * 0.75));
    const blocks = record.content.slice(-4).map((part) => {
      if (part && typeof part === "object") {
        const block = { ...(part as Record<string, unknown>) };
        if (typeof block.text === "string") {
          block.text = sliceUtf8Tail(block.text, perPartBudget);
        }
        return block;
      }
      return clampStreamingToolOutput(part, perPartBudget);
    });
    out.content = blocks;
  }

  const perFieldBudget = Math.max(1024, Math.floor(maxBytes * 0.5));
  for (const key of ["output", "stdout", "stderr", "text", "delta", "message"] as const) {
    const value = record[key];
    if (typeof value === "string") {
      out[key] = sliceUtf8Tail(value, perFieldBudget);
    }
  }
  if (typeof record.isError === "boolean") {
    out.isError = record.isError;
  }
  return out;
}
