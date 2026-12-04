/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DefaultResourceLoader } from "@earendil-works/pi-coding-agent";

import { piHome } from "../mainAgent/core/hostPaths";
import { type AgentHostState } from "../mainAgent/core/stateShape";
import { resolveDshCoreExtensionPaths } from "./dshCoreExtensionPaths";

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
  const resolvedPaths = dshCorePaths.length > 0 ? [...dshCorePaths] : [...resolveDshCoreExtensionPaths(state)];

  if (resolvedPaths.length === 0) {
    return { loaded: 0, failed: 0, failedIds: [] };
  }

  try {
    const loader = new DefaultResourceLoader({
      cwd,
      agentDir: piHome(),
      additionalExtensionPaths: resolvedPaths,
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
        source: "pi-dsh-core-extensions",
        error: errorEntry.error,
      });
    }
    const loadedPaths: string[] = [];
    for (const extension of result.extensions) {
      loadedPaths.push(extension.resolvedPath);
      emitPluginEvent("plugin/loaded", {
        id: extension.path,
        source: "pi-dsh-core-extensions",
        path: extension.path,
      });
    }
    if (loadedPaths.length > 0) {
      state.dshCoreExtensionPathsOverride = [...new Set([...state.dshCoreExtensionPathsOverride, ...loadedPaths])];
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
    return { loaded: 0, failed: resolvedPaths.length, failedIds: ["pi-dsh-core-extensions"] };
  }
}
