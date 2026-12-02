/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { invoke } from "@ninide/platform/electron-api";

export interface DataDirDescription {
  path: string;
  defaultPath: string;
  override: string | null;
  isOverridden: boolean;
}

export type DataDirSetResult =
  | { ok: true; path: string; requiresRestart: boolean }
  | { ok: false; error: string };

export function dataDirDescribe(): Promise<DataDirDescription> {
  return invoke("host:data-dir", undefined);
}

export function dataDirSet(path: string): Promise<DataDirSetResult> {
  return invoke("host:data-dir-set", { path });
}

export function dataDirReset(): Promise<{ ok: true; requiresRestart: boolean }> {
  return invoke("host:data-dir-reset", undefined);
}

export function relaunchApp(): Promise<{ ok: true }> {
  return invoke("host:relaunch", undefined);
}
