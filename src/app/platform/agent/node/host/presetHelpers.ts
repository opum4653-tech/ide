/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { resolve, join } from "node:path";
import { DefaultResourceLoader, SessionManager, type ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { defaultAppProfileHome } from "@app/pluginHost";
import { product } from "@app/product";
import { createTaskAwareTool } from "../../../../code/electronMain/host/core/taskAwareTool";
import { resolveAgentPresetSelection } from "../../../../code/electronMain/host/presets/agentPresetSelection";
import { createNinsorPlanModeExtension } from "../../../../code/electronMain/host/ninsorAgent/ninsorAgentPlanMode";
import { registerPromptCacheControl } from "../../../../code/electronMain/host/context/cacheControl";
import { registerLoopBreaker } from "../tools/guard/runtime/loopBreaker";
import { registerSecretScrubber } from "../tools/guard/security/secretScrubber";
import { type AgentHostState, type ToolDefinition } from "./core/stateShape";

let state: AgentHostState | null = null;
 
let ninsorAgentHomeImpl: () => string = () => "";

export interface InstallPresetHelpersDeps {
  state: AgentHostState;
   
  ninsorAgentHome: () => string;
}

export function installPresetHelpers(deps: InstallPresetHelpersDeps): void {
  if (deps.state) state = deps.state;
  if (deps.ninsorAgentHome) ninsorAgentHomeImpl = deps.ninsorAgentHome;
}

export function __resetPresetHelpersForTest(): void {
  state = null;
  ninsorAgentHomeImpl = () => "";
}

export function selectedProfileDirectory(): string {
  if (!state) throw new Error("preset-helpers: not installed");
  if (state.profileOptions?.profileDir) return resolve(state.profileOptions.profileDir);
  return join(
    state.profileOptions?.home ?? defaultAppProfileHome(),
    "profiles",
    state.profileOptions?.profileName ?? "desktop",
  );
}

export function createNinsorToolExtension(): ExtensionFactory {
  if (!state) throw new Error("preset-helpers: not installed");
  return (ninsorAgent) => {
    if (typeof (ninsorAgent as any).registerTool !== "function") return;
    const tools: ToolDefinition[] = state!.presetSessionRuntime?.tools ?? state!.toolRegistry.list();
    for (const tool of tools) {
      (ninsorAgent as any).registerTool(createTaskAwareTool(tool, (toolCallId) => state!.runningTasks.get(toolCallId)?.abortController?.signal));
    }
  };
}

export async function sessionPresetSelection(sessionPath?: string | null): Promise<string | null | undefined> {
  if (!state) throw new Error("preset-helpers: not installed");
  if (!sessionPath) return undefined;
  try {
    const entries = SessionManager.open(sessionPath).getEntries();
    return resolveAgentPresetSelection(entries);
  } catch {
    return undefined;
  }
}

export async function createSubagentResourceLoader(cwd: string): Promise<DefaultResourceLoader | undefined> {
  if (!state) throw new Error("preset-helpers: not installed");
  const subagentFactories: ExtensionFactory[] = [
    (ninsorAgent) => {
      registerPromptCacheControl(ninsorAgent);
      registerLoopBreaker(ninsorAgent, cwd);
      registerSecretScrubber(ninsorAgent);
    },
  ];
  const loader = new DefaultResourceLoader({
    cwd,
    agentDir: ninsorAgentHomeImpl(),
    noExtensions: true,
    extensionFactories: subagentFactories,
    systemPromptOverride: () => `You are ${product.nameShort}, an AI coding assistant in ${cwd}.`,
  });
  await loader.reload();
  return loader;
}

export function createNinsorPlanModeFactory(): ExtensionFactory {
  if (!state) throw new Error("preset-helpers: not installed");
  return createNinsorPlanModeExtension({
    resolveController: () => state!.context?.get("plan") as {
      getPlan: (sessionId: string) => Promise<{ enabled: boolean; state: string; planText: string }>;
      setEnabled: (sessionId: string, enabled: boolean) => Promise<{ enabled: boolean; state: string; planText: string }>;
      requestEnabled: (sessionId: string, enabled: boolean) => Promise<{ enabled: boolean; state: string; planText: string }>;
      commitPending: (sessionId: string) => Promise<{ enabled: boolean; state: string; planText: string }>;
      setPlan: (sessionId: string, planText: string) => Promise<{ enabled: boolean; state: string; planText: string }>;
      approve: (sessionId: string) => Promise<{ enabled: boolean; state: string; planText: string }>;
      reject: (sessionId: string) => Promise<{ enabled: boolean; state: string; planText: string }>;
    } | undefined,
  });
}
