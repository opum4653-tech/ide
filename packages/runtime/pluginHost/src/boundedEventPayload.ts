/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export const DEFAULT_EVENT_PAYLOAD_MAX_BYTES = 64 * 1024;
const TRUNCATION_MARKER = "[truncated]";
const TRUNCATED_KEY = "__ninide_truncated__";

export interface BoundedEventPayloadOptions {
  readonly maxBytes?: number;
  readonly maxDepth?: number;
  readonly maxStringBytes?: number;
  readonly maxCollectionItems?: number;
}

export interface BoundedEventPayloadResult {
  readonly value: unknown;
  readonly bytes: number;
  readonly truncated: boolean;
}

interface FitResult {
  value: unknown;
  truncated: boolean;
}

const encoder = new TextEncoder();

function jsonBytes(value: unknown): number {
  try {
    const serialized = JSON.stringify(value);
    return serialized === undefined ? 0 : encoder.encode(serialized).byteLength;
  } catch {
    return encoder.encode(JSON.stringify(String(value))).byteLength;
  }
}

function validLimit(value: number | undefined, fallback: number, minimum: number): number {
  if (value === undefined) return fallback;
  if (!Number.isSafeInteger(value) || value < minimum) {
    throw new Error(`event payload limit must be an integer >= ${minimum}`);
  }
  return value;
}

function truncateString(value: string, maxBytes: number): { value: string; truncated: boolean } {
  if (jsonBytes(value) <= maxBytes) return { value, truncated: false };
  const units = Array.from(value);
  let low = 0;
  let high = units.length;
  let best = "";
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const candidate = `${units.slice(0, middle).join("")}${TRUNCATION_MARKER}`;
    if (jsonBytes(candidate) <= maxBytes) {
      best = candidate;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  if (best) return { value: best, truncated: true };
  return { value: "", truncated: true };
}

function markerForBinary(value: ArrayBuffer | ArrayBufferView, maxBytes: number): FitResult {
  const marker = `[binary ${value.byteLength} bytes omitted]`;
  const fitted = truncateString(marker, maxBytes);
  return { value: fitted.value, truncated: true };
}

function fitValue(
  value: unknown,
  budget: number,
  depth: number,
  options: Required<
    Pick<BoundedEventPayloadOptions, "maxDepth" | "maxStringBytes" | "maxCollectionItems">
  >,
  seen: Set<object>,
): FitResult {
  if (value === undefined) return { value: undefined, truncated: false };
  if (budget < 4) return { value: null, truncated: true };
  if (value === null || typeof value === "boolean") {
    return { value, truncated: jsonBytes(value) > budget };
  }
  if (typeof value === "number") {
    if (Number.isFinite(value) && jsonBytes(value) <= budget) return { value, truncated: false };
    return { value: null, truncated: true };
  }
  if (typeof value === "string") {
    const fitted = truncateString(value, Math.min(budget, options.maxStringBytes));
    return { value: fitted.value, truncated: fitted.truncated };
  }
  if (typeof value === "bigint") {
    const fitted = truncateString(`${value}n`, Math.min(budget, options.maxStringBytes));
    return { value: fitted.value, truncated: true };
  }
  if (typeof value === "function" || typeof value === "symbol") {
    return { value: TRUNCATION_MARKER, truncated: true };
  }
  if (typeof value !== "object") return { value: TRUNCATION_MARKER, truncated: true };

  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer)
    return markerForBinary(value, budget);
  if (seen.has(value)) return { value: TRUNCATION_MARKER, truncated: true };
  if (depth >= options.maxDepth) return { value: TRUNCATION_MARKER, truncated: true };

  seen.add(value);
  try {
    if (Array.isArray(value)) {
      const output: unknown[] = [];
      let truncated = false;
      let usedBytes = 2;
      const markerBytes = jsonBytes(TRUNCATION_MARKER) + 1;
      const items = value.slice(0, options.maxCollectionItems);
      if (items.length !== value.length) truncated = true;
      for (const item of items) {
        const remaining = budget - usedBytes - 1 - (output.length > 0 ? 1 : 0);
        if (remaining < 4) {
          truncated = true;
          break;
        }
        const child = fitValue(item, remaining, depth + 1, options, seen);
        const childBytes = jsonBytes(child.value) + (output.length > 0 ? 1 : 0);
        if (usedBytes + childBytes > budget) {
          truncated = true;
          break;
        }
        output.push(child.value);
        usedBytes += childBytes;
        truncated ||= child.truncated;
      }
      if (truncated && usedBytes + markerBytes <= budget) {
        output.push(TRUNCATION_MARKER);
      }
      return { value: output, truncated };
    }

    const output: Record<string, unknown> = {};
    let truncated = false;
    let usedBytes = 2;
    let propCount = 0;
    const truncFlagBytes = jsonBytes(TRUNCATED_KEY) + 6;
    let keys: string[];
    try {
      keys = Object.keys(value);
    } catch {
      return { value: TRUNCATION_MARKER, truncated: true };
    }
    if (keys.length > options.maxCollectionItems) {
      keys = keys.slice(0, options.maxCollectionItems);
      truncated = true;
    }
    for (const key of keys) {
      let item: unknown;
      try {
        item = (value as Record<string, unknown>)[key];
      } catch {
        truncated = true;
        continue;
      }
      if (item === undefined) continue;
      const safeKey = truncateString(
        key,
        Math.min(options.maxStringBytes, Math.max(16, budget)),
      ).value;
      const keyBytes = jsonBytes(safeKey) + 1 + (propCount > 0 ? 1 : 0);
      const remaining = budget - usedBytes - keyBytes;
      if (remaining < 4) {
        truncated = true;
        break;
      }
      const child = fitValue(item, remaining, depth + 1, options, seen);
      const childBytes = child.value === undefined ? 0 : keyBytes + jsonBytes(child.value);
      if (usedBytes + childBytes > budget) {
        truncated = true;
        break;
      }
      if (child.value !== undefined) {
        output[safeKey] = child.value;
        usedBytes += childBytes;
        propCount += 1;
      }
      truncated ||= child.truncated;
    }
    if (truncated && !(TRUNCATED_KEY in output) && usedBytes + truncFlagBytes <= budget) {
      output[TRUNCATED_KEY] = true;
    }
    return { value: output, truncated };
  } finally {
    seen.delete(value);
  }
}

export function boundEventPayload(
  value: unknown,
  options: BoundedEventPayloadOptions = {},
): BoundedEventPayloadResult {
  const maxBytes = validLimit(options.maxBytes, DEFAULT_EVENT_PAYLOAD_MAX_BYTES, 16);
  const resolved = {
    maxDepth: validLimit(options.maxDepth, 8, 1),
    maxStringBytes: validLimit(options.maxStringBytes, 16 * 1024, 16),
    maxCollectionItems: validLimit(options.maxCollectionItems, 256, 1),
  } as const;
  if (value === undefined) return { value: undefined, bytes: 0, truncated: false };
  const fitted = fitValue(value, maxBytes, 0, resolved, new Set());
  const bytes = jsonBytes(fitted.value);
  if (bytes <= maxBytes)
    return {
      value: fitted.value,
      bytes,
      truncated: fitted.truncated || jsonBytes(value) > maxBytes,
    };
  return { value: null, bytes: 4, truncated: true };
}
