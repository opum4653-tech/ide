/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";

import { parseCordisPatch, patchRowsToNinIDE, type PluginPatch } from "@ninide/plugin-host";

import { piHome as _piHome } from "../../mainAgent/core/hostPaths";

let piHome: () => string;
let emitPluginEvent: (type: string, payload: unknown) => void;

export function installOverridePatches(deps: {
  piHome: () => string;
  emitPluginEvent: (type: string, payload: unknown) => void;
}): void {
  if (deps.piHome) piHome = deps.piHome;
  if (deps.emitPluginEvent) emitPluginEvent = deps.emitPluginEvent;
}

export const OVERRIDE_PATCH_FILE = "ninide.overrides.patch.yml" as const;

async function overridePatchPath(): Promise<string | null> {
  const candidate = join(piHome(), OVERRIDE_PATCH_FILE);
  try {
    const stats = await stat(candidate);
    return stats.isFile() ? candidate : null;
  } catch {
    return null;
  }
}

async function readOverridePatches(): Promise<PluginPatch[][] | undefined> {
  const patchPath = await overridePatchPath();
  if (!patchPath) return [];

  let source: string;
  try {
    source = await readFile(patchPath, "utf-8");
  } catch (error) {
    console.warn(`[ninide] failed to read override patch ${patchPath}:`, error);
    return undefined;
  }
  if (!source.trim()) return [];

  try {
    const parsed = parseCordisPatch(source);
    const scope = {
      dshHomePath: (sub: string) => join(piHome(), sub),

      process: {
        platform: process.platform,
        cwd: process.cwd,
        env: process.env,
      },
    };
    return parsed.layers.map((layer) => patchRowsToNinIDE(layer.rows, scope) as PluginPatch[]);
  } catch (error) {
    console.warn(`[ninide] override patch ${patchPath} was rejected:`, error);
    emitPluginEvent("plugin/failed", { id: "ninide-overrides", error: String(error) });
    return undefined;
  }
}

export {
  overridePatchPath,
  readOverridePatches,
};
