/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  permissionHandlers,
  resolvePermissionAction,
  type PermissionAction,
  type PermissionMode,
  type PermissionRule,
} from "@ninide/auth-permission";

export async function evaluateViaBridge(
  tool: string,
  pattern?: string,
): Promise<PermissionAction | undefined> {
  return resolvePermissionAction(await permissionHandlers.readRules(), tool, pattern);
}

export async function readRulesViaBridge(): Promise<PermissionRule[]> {
  return permissionHandlers.readRules();
}

export async function writeRulesViaBridge(rules: PermissionRule[]): Promise<void> {
  return permissionHandlers.writeRules(rules);
}

export async function readModeViaBridge(): Promise<PermissionMode> {
  return permissionHandlers.readMode();
}

export async function writeModeViaBridge(mode: PermissionMode): Promise<void> {
  return permissionHandlers.writeMode(mode);
}

export const agentPermissionBridge = {
  readRules: readRulesViaBridge,
  writeRules: writeRulesViaBridge,
  readMode: readModeViaBridge,
  writeMode: writeModeViaBridge,
  evaluate: evaluateViaBridge,
} as const;
