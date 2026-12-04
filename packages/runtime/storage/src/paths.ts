/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { homedir } from "node:os";
import { join } from "node:path";

export function agentHome(): string {
  return (
    process.env.NINIDE_AGENT_DIR ??
    process.env.PI_CODING_AGENT_DIR ??
    join(process.env.PI_HOME ?? homedir(), ".ninide", "agent")
  );
}

export function agentPath(...segments: string[]): string {
  return join(agentHome(), ...segments);
}

export function defaultAgentWorkspace(): string {
  const override = process.env.NINIDE_DEFAULT_WORKSPACE?.trim();
  return override || join(agentHome(), "workspace");
}

export function userAgentsHome(): string {
  return (
    process.env.NINIDE_USER_AGENTS_DIR
    ?? join(agentHome(), "..", "agents")
  );
}

let pinnedByUs = false;

export function pinPiAgentDirEnv(): boolean {
  if (process.env.PI_CODING_AGENT_DIR) return false;
  process.env.PI_CODING_AGENT_DIR = agentHome();
  pinnedByUs = true;
  return true;
}

export function isPiAgentDirPinnedByUs(): boolean {
  return pinnedByUs;
}

export function resetPiAgentDirPinForTests(): void {
  pinnedByUs = false;
}
