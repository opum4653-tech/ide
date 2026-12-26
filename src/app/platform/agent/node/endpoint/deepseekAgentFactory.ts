/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { DeepSeekNinsorAgentRuntime, DeepSeekNinsorToolHooks } from "../../../../code/electronMain/deepseek/deepseekRuntime";

let createDeepSeekAgentImpl: (options: CreateDeepSeekAgentOptions) => Promise<DeepSeekNinsorAgentRuntime> = async () => ({} as any);
let resumeDeepSeekAgentImpl: (options: CreateDeepSeekAgentOptions) => Promise<DeepSeekNinsorAgentRuntime> = async () => ({} as any);

export interface CreateDeepSeekAgentOptions {
  sessionId: string;
  cwd?: string;
  parentSession?: string;
  provider?: string;
  model?: string;
  maxTokens?: number;
  seed?: readonly unknown[];
  toolHooks?: DeepSeekNinsorToolHooks;
  signal?: AbortSignal;
  resume?: boolean;
}

export async function createDeepSeekAgentRuntime(options: CreateDeepSeekAgentOptions): Promise<DeepSeekNinsorAgentRuntime> {
  return (options.resume ? resumeDeepSeekAgentImpl : createDeepSeekAgentImpl)(options);
}

export async function createDeepSeekAgent(options: CreateDeepSeekAgentOptions): Promise<DeepSeekNinsorAgentRuntime> {
  return createDeepSeekAgentImpl(options);
}

export async function resumeDeepSeekAgent(options: CreateDeepSeekAgentOptions): Promise<DeepSeekNinsorAgentRuntime> {
  return resumeDeepSeekAgentImpl(options);
}

export interface InstallDeepSeekAgentFactoryDeps {
  createDeepSeekAgent: (options: CreateDeepSeekAgentOptions) => Promise<DeepSeekNinsorAgentRuntime>;
  resumeDeepSeekAgent: (options: CreateDeepSeekAgentOptions) => Promise<DeepSeekNinsorAgentRuntime>;
}

export function installDeepSeekAgentFactory(deps: InstallDeepSeekAgentFactoryDeps): void {
  if (deps.createDeepSeekAgent) createDeepSeekAgentImpl = deps.createDeepSeekAgent;
  if (deps.resumeDeepSeekAgent) resumeDeepSeekAgentImpl = deps.resumeDeepSeekAgent;
}

export function __resetDeepSeekAgentFactoryForTest(): void {
  createDeepSeekAgentImpl = async () => ({} as any);
  resumeDeepSeekAgentImpl = async () => ({} as any);
}
