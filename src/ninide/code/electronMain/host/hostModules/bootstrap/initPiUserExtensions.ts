/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { app } from "electron";

import { createExtensionRuntime, discoverAndLoadExtensions } from "@earendil-works/pi-coding-agent";

import { type AgentHostState } from "../stateShape";

export interface InitPiUserExtensionsDeps {
  state: AgentHostState;
  cwd: string;
   
  emitPluginEvent: (type: string, payload: unknown) => void;
}

export interface PiUserExtensionLoadResult {
   
  loaded: number;
   
  failed: number;
   
  failedIds: string[];
}

async function collectBridgeExtensionPaths(): Promise<string[]> {
  try {
    const lockfilePath = join(app.getPath("userData"), "pi-extensions", "installed.json");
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

export async function initPiUserExtensions(
  deps: InitPiUserExtensionsDeps,
): Promise<PiUserExtensionLoadResult> {
  const { state, cwd, emitPluginEvent } = deps;

  const bridgePaths = await collectBridgeExtensionPaths();
  const loadPaths = [...state.profilePiPackagePaths, ...bridgePaths];

  if (loadPaths.length === 0) {
    return { loaded: 0, failed: 0, failedIds: [] };
  }

  const runtime = createExtensionRuntime();

  try {
    const result = await discoverAndLoadExtensions(
      loadPaths,
      cwd,
      undefined,
      undefined,  
    );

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
