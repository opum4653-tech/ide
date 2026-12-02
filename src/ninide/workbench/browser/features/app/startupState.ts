/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Top-level layout routing state separating the Startup / Welcome experience
 * from the full IDE Workspace shell.
 */

export type LayoutMode = "startup" | "ide";

export type StartupView = "welcome" | "settings";

export interface StartupScreenState {
  layoutMode: LayoutMode;
  startupView: StartupView;
  enteringWorkspace: boolean;
  enteringWorkspacePath: string | null;
}

export const INITIAL_STARTUP_STATE: StartupScreenState = {
  layoutMode: "startup",
  startupView: "welcome",
  enteringWorkspace: false,
  enteringWorkspacePath: null,
};

export function formatWorkspaceLabel(cwd: string): string {
  const normalized = cwd.replace(/[\\/]+$/, "");
  const sepIdx = Math.max(normalized.lastIndexOf("/"), normalized.lastIndexOf("\\"));
  return sepIdx >= 0 ? normalized.slice(sepIdx + 1) || normalized : normalized;
}
