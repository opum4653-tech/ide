/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { installHostModules, type InstallHostModuleDomainInput } from "./installHostModules";

const INSTALLED_MODULES: Set<string> = new Set();

export function listInstalledModules(): readonly string[] {
  return [...INSTALLED_MODULES];
}

export function microkernelReady(): boolean {
  return INSTALLED_MODULES.size > 0;
}

export function installMicrokernelHost(state: Parameters<typeof installHostModules>[0], deps: InstallHostModuleDomainInput): void {
  if (INSTALLED_MODULES.size > 0) {

    return;
  }
  installHostModules(state, deps);
  for (const moduleTag of MICROKERNEL_MODULE_TAGS) INSTALLED_MODULES.add(moduleTag);
}

export function disposeMicrokernelHost(): void {
  INSTALLED_MODULES.clear();
}

export const MICROKERNEL_MODULE_TAGS: readonly string[] = [
  "harness-cursors",
  "hook-permission",
  "profile/override-patches",
  "profile/snapshot",
  "profile/bundles",
  "plugin-event-bus",
  "plugin-state",
  "session-metadata",
  "session-store",
  "subagent-runtime",
  "agent-prompt",
  "workbench-scope",
  "agent-model",
  "plugin-mutations",
  "deepseek/agent-runtime",
  "deepseek/cordis-runtime",
  "team-runner",
  "provider-registry",
  "profile-reload-transaction",
  "session-rebind",
  "pi-extension-configure",
  "agent-preset-runtime",
  "dispose-internal",
  "workbench-scope-sync",
  "ui-request-resolver",
] as const;
