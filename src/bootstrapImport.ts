/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's .
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/app/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const _dirname = dirname(fileURLToPath(import.meta.url));

function resolveAppRoot(startDir: string): string {
  const candidates = [
    resolve(startDir, ".."),
    resolve(startDir, "..", ".."),
    resolve(startDir, "..", "..", ".."),
    process.cwd(),
  ];
  for (const candidate of candidates) {
    if (existsSync(join(candidate, "product.json"))) {
      return candidate;
    }
  }
  return resolve(startDir, "..");
}

export const appRoot = resolveAppRoot(_dirname);

export function toFileUrl(relativeOrAbsolutePath: string): string {
  return pathToFileURL(resolve(appRoot, relativeOrAbsolutePath)).href;
}

export async function load<T = unknown>(modulePath: string): Promise<T> {
  return (await import(modulePath)) as T;
}
