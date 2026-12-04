/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { resolve, join } from "node:path";
import { DefaultResourceLoader, SessionManager, type ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { defaultNinIDEProfileHome } from "@ninide/plugin-host";
import { createTaskAwareTool } from "../../core/taskAwareTool";
import { resolveAgentPresetSelection } from "../../presets/agentPresetSelection";
import { createPiPlanModeExtension } from "../../pi/piPlanMode";
import { registerPromptCacheControl } from "../../extensions/context/cacheControl";
import { registerLoopBreaker } from "../../extensions/guard/loopBreaker";
import { registerSecretScrubber } from "../../extensions/guard/secretScrubber";
import { type AgentHostState, type ToolDefinition } from "../core/stateShape";

let state: AgentHostState | null = null;
 
let piHomeImpl: () => string = () => "";

export interface InstallPresetHelpersDeps {
  state: AgentHostState;
   
  piHome: () => string;
}

export function installPresetHelpers(deps: InstallPresetHelpersDeps): void {
  if (deps.state) state = deps.state;
  if (deps.piHome) piHomeImpl = deps.piHome;
}

export function __resetPresetHelpersForTest(): void {
  state = null;
  piHomeImpl = () => "";
}

export function selectedProfileDirectory(): string {
  if (!state) throw new Error("preset-helpers: not installed");
  if (state.profileOptions?.profileDir) return resolve(state.profileOptions.profileDir);
  return join(
    state.profileOptions?.home ?? defaultNinIDEProfileHome(),
    "profiles",
    state.profileOptions?.profileName ?? "desktop",
  );
}

export function createPiToolExtension(): ExtensionFactory {
  if (!state) throw new Error("preset-helpers: not installed");
  return (pi) => {
    if (typeof (pi as any).registerTool !== "function") return;
    const tools: ToolDefinition[] = state!.presetSessionRuntime?.tools ?? state!.toolRegistry.list();
    for (const tool of tools) {
      (pi as any).registerTool(createTaskAwareTool(tool, (toolCallId) => state!.runningTasks.get(toolCallId)?.abortController?.signal));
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
  const presetPrompt = state!.presetSessionRuntime?.modelFacingSystemPrompt.trim();
  const subagentFactories: ExtensionFactory[] = [
    (pi) => {
      registerPromptCacheControl(pi);
      registerLoopBreaker(pi, cwd);
      registerSecretScrubber(pi);
    },
  ];
  const loader = new DefaultResourceLoader({
    cwd,
    agentDir: piHomeImpl(),
    noExtensions: true,
    extensionFactories: subagentFactories,
    ...(presetPrompt
      ? {
          systemPromptOverride: (base) =>
            [base, presetPrompt].filter((value): value is string => Boolean(value?.trim())).join("\n\n") || undefined,
        }
      : {}),
  });
  await loader.reload();
  return loader;
}

export function createPiPlanModeFactory(): ExtensionFactory {
  if (!state) throw new Error("preset-helpers: not installed");
  return createPiPlanModeExtension({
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
