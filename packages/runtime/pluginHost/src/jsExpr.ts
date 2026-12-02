/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface JsExpr {
  readonly __jsExpr: string;
}

export function isJsExpr(value: unknown): value is JsExpr {
  return !!value && typeof value === "object" && "__jsExpr" in (value as object)
    && typeof (value as JsExpr).__jsExpr === "string";
}

const EVAL_ARGS: readonly string[] = ["ctx", "expr", "with (ctx) { return eval(expr) }"];
let cachedEvaluate: ((ctx: Record<string, unknown>, expr: string) => unknown) | null = null;

export function evaluate(ctx: Record<string, unknown>, expr: string): unknown {
  if (!cachedEvaluate) {
    // eslint-disable-next-line @typescript-eslint/no-implied-eval, no-new-func
    cachedEvaluate = Reflect.construct(Function, [...EVAL_ARGS]) as (
      ctx: Record<string, unknown>,
      expr: string,
    ) => unknown;
  }
  return cachedEvaluate(ctx, expr);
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
