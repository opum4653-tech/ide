/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { resolveUserDataDir } from "../../agentSlot/workerBridge";

import { DefaultResourceLoader } from "@earendil-works/pi-coding-agent";

import { ninsorAgentHome } from "../../../../platform/agent/node/host/core/hostPaths";
import { type AgentHostState } from "../../../../platform/agent/node/host/core/stateShape";

export interface InitNinsorUserExtensionsDeps {
  state: AgentHostState;
  cwd: string;
   
  emitPluginEvent: (type: string, payload: unknown) => void;
}

export interface NinsorAgentUserExtensionLoadResult {
   
  loaded: number;
   
  failed: number;
   
  failedIds: string[];
}

async function collectBridgeExtensionPaths(): Promise<string[]> {
  try {
    const lockfilePath = join(resolveUserDataDir() ?? ".", "pi-extensions", "installed.json");
    const raw = await readFile(lockfilePath, "utf8");
    const parsed = JSON.parse(raw) as { extensions?: Record<string, { path?: string }> };
    if (!parsed.extensions || typeof parsed.extensions !== "object") return [];
    const out: string[] = [];
    for (const [, entry] of Object.entries(parsed.extensions)) {
      if (typeof entry?.path === "string" && entry.path.length > 0) {
        out.push(entry.path);
      }
    }
    return out;
  } catch {
     
    return [];
  }
}

export async function initNinsorUserExtensions(
  deps: InitNinsorUserExtensionsDeps,
): Promise<NinsorAgentUserExtensionLoadResult> {
  const { state, cwd, emitPluginEvent } = deps;

  const bridgePaths = await collectBridgeExtensionPaths();
  const localDropDir = join(resolveUserDataDir() ?? ".", "extensions");
  const localDropPaths = existsSync(localDropDir)
    ? readdirSync(localDropDir, { withFileTypes: true })
        .filter((e) => e.isFile() && /\.(ts|js|mjs)$/i.test(e.name))
        .map((e) => join(localDropDir, e.name))
    : [];
  const loadPaths = [...new Set([...state.profileNinsorPackagePaths, ...bridgePaths, ...localDropPaths])].filter((entry) => existsSync(entry));

  if (loadPaths.length === 0) {
    return { loaded: 0, failed: 0, failedIds: [] };
  }

  try {
    const loader = new DefaultResourceLoader({
      cwd,
      agentDir: ninsorAgentHome(),
      additionalExtensionPaths: loadPaths,
      noExtensions: true,
      noSkills: true,
      noPromptTemplates: true,
      noThemes: true,
      noContextFiles: true,
    });
    await loader.reload();
    const result = loader.getExtensions();

    const failedIds: string[] = [];
    for (const errorEntry of result.errors) {
      failedIds.push(errorEntry.path);
      emitPluginEvent("plugin/failed", {
        id: errorEntry.path,
        source: "pi-user-extensions",
        error: errorEntry.error,
      });
    }
    for (const extension of result.extensions) {
      if (!state.profileNinsorResourcePaths.extensions.includes(extension.resolvedPath)) {
        state.profileNinsorResourcePaths.extensions.push(extension.resolvedPath);
      }
      emitPluginEvent("plugin/loaded", {
        id: extension.path,
        source: "pi-user-extensions",
        path: extension.path,
      });
    }

    return {
      loaded: result.extensions.length,
      failed: failedIds.length,
      failedIds,
    };
  } catch (error) {

    emitPluginEvent("plugin/failed", {
      id: "pi-user-extensions",
      source: "pi-user-extensions",
      error: error instanceof Error ? error.message : String(error),
    });
    return { loaded: 0, failed: loadPaths.length, failedIds: ["pi-user-extensions"] };
  }
}
