/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export function errorCode(error: unknown): string | undefined {
  return error && typeof error === "object" && "code" in error
    ? String((error as { code?: unknown }).code)
    : undefined;
}

export function isMissingSource(error: unknown): boolean {
  return errorCode(error) === "ENOENT";
}

export function legacySourceError(label: string, path: string, error: unknown): Error {
  return new Error(`${label} legacy source failed: ${path}`, { cause: error });
}
