/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { DeepSeekPiAgentRuntime, DeepSeekPiToolHooks } from "../../../../src/app/code/electronMain/deepseek/deepseekRuntime";

let createDeepSeekAgentImpl: (options: CreateDeepSeekAgentOptions) => Promise<DeepSeekPiAgentRuntime> = async () => ({} as any);
let resumeDeepSeekAgentImpl: (options: CreateDeepSeekAgentOptions) => Promise<DeepSeekPiAgentRuntime> = async () => ({} as any);

export interface CreateDeepSeekAgentOptions {
  sessionId: string;
  cwd?: string;
  parentSession?: string;
  provider?: string;
  model?: string;
  maxTokens?: number;
  seed?: readonly unknown[];
  toolHooks?: DeepSeekPiToolHooks;
  signal?: AbortSignal;
  resume?: boolean;
}

export async function createDeepSeekAgentRuntime(options: CreateDeepSeekAgentOptions): Promise<DeepSeekPiAgentRuntime> {
  return (options.resume ? resumeDeepSeekAgentImpl : createDeepSeekAgentImpl)(options);
}

export async function createDeepSeekAgent(options: CreateDeepSeekAgentOptions): Promise<DeepSeekPiAgentRuntime> {
  return createDeepSeekAgentImpl(options);
}

export async function resumeDeepSeekAgent(options: CreateDeepSeekAgentOptions): Promise<DeepSeekPiAgentRuntime> {
  return resumeDeepSeekAgentImpl(options);
}

export interface InstallDeepSeekAgentFactoryDeps {
  createDeepSeekAgent: (options: CreateDeepSeekAgentOptions) => Promise<DeepSeekPiAgentRuntime>;
  resumeDeepSeekAgent: (options: CreateDeepSeekAgentOptions) => Promise<DeepSeekPiAgentRuntime>;
}

export function installDeepSeekAgentFactory(deps: InstallDeepSeekAgentFactoryDeps): void {
  if (deps.createDeepSeekAgent) createDeepSeekAgentImpl = deps.createDeepSeekAgent;
  if (deps.resumeDeepSeekAgent) resumeDeepSeekAgentImpl = deps.resumeDeepSeekAgent;
}

export function __resetDeepSeekAgentFactoryForTest(): void {
  createDeepSeekAgentImpl = async () => ({} as any);
  resumeDeepSeekAgentImpl = async () => ({} as any);
}
