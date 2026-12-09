/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Mastra (`packages/core/src/storage/domains/workflows/state-patch.ts`):
 *  Copyright (c) 2025 Kepler Software, Inc. — Licensed under the Apache License 2.0.
 *--------------------------------------------------------------------------------------------*/

export type StatePatchOp =
  | { op: "set"; path: (string | number)[]; value: unknown }
  | { op: "delete"; path: (string | number)[] };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function diffState(prev: unknown, next: unknown): StatePatchOp[] {
  const ops: StatePatchOp[] = [];
  diffValue(prev, next, [], ops);
  return ops;
}

function diffValue(prev: unknown, next: unknown, path: (string | number)[], ops: StatePatchOp[]): void {
  if (prev === next) return;
  if (Array.isArray(prev) && Array.isArray(next)) {
    if (next.length < prev.length) {
      ops.push({ op: "set", path, value: next });
      return;
    }
    for (let i = 0; i < prev.length; i++) diffValue(prev[i], next[i], [...path, i], ops);
    for (let i = prev.length; i < next.length; i++) ops.push({ op: "set", path: [...path, i], value: next[i] });
    return;
  }
  if (isObject(prev) && isObject(next)) {
    for (const key of Object.keys(prev)) {
      if (!Object.hasOwn(next, key)) ops.push({ op: "delete", path: [...path, key] });
    }
    for (const key of Object.keys(next)) {
      if (Object.hasOwn(prev, key)) diffValue(prev[key], next[key], [...path, key], ops);
      else ops.push({ op: "set", path: [...path, key], value: next[key] });
    }
    return;
  }
  ops.push({ op: "set", path, value: next });
}

function childOf(container: Record<string | number, unknown> | unknown[], key: string | number): unknown {
  return Object.hasOwn(container, key) ? (container as Record<string | number, unknown>)[key] : undefined;
}

function setChild(container: Record<string | number, unknown> | unknown[], key: string | number, value: unknown): void {
  Object.defineProperty(container, key, { value, writable: true, enumerable: true, configurable: true });
}

export function applyStatePatch<T = Record<string, unknown>>(root: T, ops: readonly StatePatchOp[]): T {
  return applyOps(root, ops) as T;
}

export function patchState<T = Record<string, unknown>>(root: T, ops: readonly StatePatchOp[]): T {
  return applyOps(root, ops, new Set()) as T;
}

function applyOps(root: unknown, ops: readonly StatePatchOp[], copies?: Set<object>): unknown {
  const own = (value: unknown): unknown => {
    if (!copies || typeof value !== "object" || value === null || copies.has(value)) return value;
    const copy = Array.isArray(value) ? value.slice() : { ...value };
    copies.add(copy);
    return copy;
  };
  const copyOf = (value: unknown): unknown => {
    const copy = structuredClone(value);
    if (typeof copy === "object" && copy !== null) copies?.add(copy);
    return copy;
  };

  let result = root;
  for (const op of ops) {
    if (op.path.length === 0) {
      if (op.op === "set") result = copyOf(op.value);
      continue;
    }
    result = own(result);
    let container = result as Record<string | number, unknown> | unknown[];
    let valid = typeof container === "object" && container !== null;
    for (let i = 0; valid && i < op.path.length - 1; i++) {
      const key = op.path[i]!;
      let child = childOf(container, key);
      if (typeof child !== "object" || child === null) {
        if (op.op === "delete") {
          valid = false;
          break;
        }
        child = typeof op.path[i + 1] === "number" ? [] : {};
        copies?.add(child as object);
        setChild(container, key, child);
      } else if (copies && !copies.has(child)) {
        child = own(child);
        setChild(container, key, child);
      }
      container = child as Record<string | number, unknown> | unknown[];
    }
    if (!valid) continue;
    const key = op.path[op.path.length - 1]!;
    if (op.op === "set") {
      setChild(container, key, copyOf(op.value));
    } else if (Object.hasOwn(container, key)) {
      delete (container as Record<string | number, unknown>)[key];
    }
  }
  return result;
}
