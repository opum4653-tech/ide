/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AppShellRuntime } from "./types";

export interface BootProgressState {
  progress: number;
  stageLabel: string;
  ready: boolean;
}

export function computeBootProgress(
  runtime: Pick<AppShellRuntime, "init" | "initError" | "workspaces" | "models">,
  timedOut: boolean,
): BootProgressState {
  if (timedOut) {
    return {
      progress: 100,
      stageLabel: "Ready",
      ready: true,
    };
  }

  if (!runtime.init && !runtime.initError) {
    return {
      progress: 35,
      stageLabel: "Initializing Rust Agent Core…",
      ready: false,
    };
  }

  if (runtime.initError) {
    return {
      progress: 100,
      stageLabel: "Core initialized with warnings",
      ready: true,
    };
  }

  // `init` is present; workspaces & models are populated during bootstrap
  const hasModelsOrWorkspaces =
    Array.isArray(runtime.workspaces) && Array.isArray(runtime.models);

  if (!hasModelsOrWorkspaces) {
    return {
      progress: 75,
      stageLabel: "Loading Workspace & Tools…",
      ready: false,
    };
  }

  return {
    progress: 100,
    stageLabel: "Ready",
    ready: true,
  };
}
