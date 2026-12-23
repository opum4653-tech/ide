/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AgentHostDeps } from "./runtimePorts";

let registeredDeps: AgentHostDeps = {};

export function configureAgentHost(deps: AgentHostDeps): void {
  registeredDeps = { ...registeredDeps, ...deps };
}

export function getAgentHostDeps(): Readonly<AgentHostDeps> {
  return registeredDeps;
}

export function resetAgentHost(): void {
  registeredDeps = {};
}
