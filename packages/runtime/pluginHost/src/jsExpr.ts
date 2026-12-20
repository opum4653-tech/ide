/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface JsExpr {
  readonly __jsExpr: string;
}

export function isJsExpr(value: unknown): value is JsExpr {
  return !!value && typeof value === "object" && "__jsExpr" in (value as object)
    && typeof (value as JsExpr).__jsExpr === "string";
}

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function readPath(ctx: Record<string, unknown>, pathExpr: string): unknown {
  const parts = pathExpr.split(".").map((p) => p.trim()).filter(Boolean);
  let cur: unknown = ctx;
  for (const part of parts) {
    if (FORBIDDEN_KEYS.has(part)) return undefined;
    if (!cur || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

function parseAtom(ctx: Record<string, unknown>, raw: string): unknown {
  const expr = raw.trim();
  if (!expr) return undefined;
  if (expr === "true") return true;
  if (expr === "false") return false;
  if (expr === "null") return null;
  if (expr === "undefined") return undefined;
  if ((expr.startsWith("'") && expr.endsWith("'")) || (expr.startsWith("\"") && expr.endsWith("\""))) {
    return expr.slice(1, -1);
  }
  if (/^-?\d+(?:\.\d+)?$/.test(expr)) return Number(expr);
  if (expr.startsWith("!")) return !Boolean(parseAtom(ctx, expr.slice(1)));
  return readPath(ctx, expr);
}

/**
 * Safe non-eval expression evaluator for plugin YAML interpolation.
 * Supports literals, property paths, unary `!`, `===`/`!==`, and `||`/`&&`.
 */
export function evaluate(ctx: Record<string, unknown>, expr: string): unknown {
  const trimmed = expr.trim();
  if (!trimmed) return undefined;
  if (trimmed.includes("||")) {
    for (const part of trimmed.split("||")) {
      const val = evaluate(ctx, part);
      if (val) return val;
    }
    return false;
  }
  if (trimmed.includes("&&")) {
    let last: unknown = true;
    for (const part of trimmed.split("&&")) {
      last = evaluate(ctx, part);
      if (!last) return last;
    }
    return last;
  }
  for (const op of ["===", "!==", "==", "!="] as const) {
    const idx = trimmed.indexOf(op);
    if (idx > 0) {
      const lhs = parseAtom(ctx, trimmed.slice(0, idx));
      const rhs = parseAtom(ctx, trimmed.slice(idx + op.length));
      if (op === "===") return lhs === rhs;
      if (op === "!==") return lhs !== rhs;
      if (op === "==") return lhs == rhs;
      return lhs != rhs;
    }
  }
  return parseAtom(ctx, trimmed);
}

export function interpolate(
  ctx: Record<string, unknown>,
  value: unknown,
): unknown {
  if (isJsExpr(value)) return evaluate(ctx, value.__jsExpr);
  if (value === null || value === undefined) return value;
  if (typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((entry) => interpolate(ctx, entry));
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    out[key] = interpolate(ctx, entry);
  }
  return out;
}
