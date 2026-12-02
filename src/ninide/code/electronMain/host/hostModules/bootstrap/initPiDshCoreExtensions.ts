/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createExtensionRuntime, discoverAndLoadExtensions } from "@earendil-works/pi-coding-agent";

import { type AgentHostState } from "../stateShape";

export interface InitPiDshCoreExtensionsDeps {
  state: AgentHostState;
  cwd: string;
   
  emitPluginEvent: (type: string, payload: unknown) => void;

  dshCorePaths: readonly string[];
}

export interface PiDshCoreExtensionLoadResult {
   
  loaded: number;
   
  failed: number;
   
  failedIds: string[];
}

export async function initPiDshCoreExtensions(
  deps: InitPiDshCoreExtensionsDeps,
): Promise<PiDshCoreExtensionLoadResult> {
  const { state, cwd, emitPluginEvent, dshCorePaths } = deps;

  if (dshCorePaths.length === 0) {
    return { loaded: 0, failed: 0, failedIds: [] };
  }

  const runtime = createExtensionRuntime();

  try {
    const result = await discoverAndLoadExtensions(
      [...dshCorePaths],
      cwd,
      undefined,
      undefined,  
    );

    const failedIds: string[] = [];
    for (const errorEntry of result.errors) {
      failedIds.push(errorEntry.path);
      emitPluginEvent("plugin/failed", {
        id: errorEntry.path,
        source: "pi-dsh-core-extensions",
        error: errorEntry.error,
      });
    }
    for (const extension of result.extensions) {
      emitPluginEvent("plugin/loaded", {
        id: extension.path,
        source: "pi-dsh-core-extensions",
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
      id: "pi-dsh-core-extensions",
      source: "pi-dsh-core-extensions",
      error: error instanceof Error ? error.message : String(error),
    });
    return { loaded: 0, failed: dshCorePaths.length, failedIds: ["pi-dsh-core-extensions"] };
  }
}
