/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";

import { parseCordisPatch, patchRowsToApp, type PluginPatch } from "@app/pluginHost";

import { ninsorAgentHome as _piHome } from "../../../../../platform/agent/node/host/core/hostPaths";

let ninsorAgentHome: () => string;
let emitPluginEvent: (type: string, payload: unknown) => void;

export function installOverridePatches(deps: {
  ninsorAgentHome: () => string;
  emitPluginEvent: (type: string, payload: unknown) => void;
}): void {
  if (deps.ninsorAgentHome) ninsorAgentHome = deps.ninsorAgentHome;
  if (deps.emitPluginEvent) emitPluginEvent = deps.emitPluginEvent;
}

export const OVERRIDE_PATCH_FILE = "app.overrides.patch.yml" as const;

async function overridePatchPath(): Promise<string | null> {
  const candidate = join(ninsorAgentHome(), OVERRIDE_PATCH_FILE);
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
    console.warn(`[app] failed to read override patch ${patchPath}:`, error);
    return undefined;
  }
  if (!source.trim()) return [];

  try {
    const parsed = parseCordisPatch(source);
    const scope = {
      dshHomePath: (sub: string) => join(ninsorAgentHome(), sub),

      process: {
        platform: process.platform,
        cwd: process.cwd,
        env: process.env,
      },
    };
    return parsed.layers.map((layer) => patchRowsToApp(layer.rows, scope) as PluginPatch[]);
  } catch (error) {
    console.warn(`[app] override patch ${patchPath} was rejected:`, error);
    emitPluginEvent("plugin/failed", { id: "app-overrides", error: String(error) });
    return undefined;
  }
}

export {
  overridePatchPath,
  readOverridePatches,
};
