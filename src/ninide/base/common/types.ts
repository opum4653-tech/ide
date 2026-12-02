/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/vs/base/common/types.ts at
 *  3c3f56db86a4034c108ae3642c8a58173d31b1ae.
 *  Licensed under the MIT License. See ../LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

export type SingleOrMany<T> = T | T[];

export function isString(str: unknown): str is string {
  return typeof str === "string";
}

export function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((elem) => isString(elem));
}

export function isObject(obj: unknown): obj is Record<string, unknown> {
  return (
    typeof obj === "object" &&
    obj !== null &&
    !Array.isArray(obj) &&
    !(obj instanceof RegExp) &&
    !(obj instanceof Date)
  );
}

export function isNumber(obj: unknown): obj is number {
  return typeof obj === "number" && !Number.isNaN(obj);
}

export function isBoolean(obj: unknown): obj is boolean {
  return obj === true || obj === false;
}

export function isUndefined(obj: unknown): obj is undefined {
  return typeof obj === "undefined";
}

export function isUndefinedOrNull(obj: unknown): obj is undefined | null {
  return isUndefined(obj) || obj === null;
}

export function hasKey<K extends PropertyKey>(
  obj: unknown,
  candidates: Record<K, unknown>,
): obj is Record<K, unknown> {
  if (!isObject(obj)) return false;
  return Object.keys(candidates).every((key) => key in obj);
}
