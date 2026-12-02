/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/bootstrap-import.ts for NinIDE.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/ninide/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const _dirname = dirname(fileURLToPath(import.meta.url));

export const appRoot = resolve(_dirname, "..");

export function toFileUrl(relativeOrAbsolutePath: string): string {
  return pathToFileURL(resolve(appRoot, relativeOrAbsolutePath)).href;
}

export async function load<T = unknown>(modulePath: string): Promise<T> {
  return (await import(modulePath)) as T;
}
