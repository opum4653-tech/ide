/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { invoke, listen } from "@app/platform/electron-api";
import type {
  AgentInitOutcome,
  AgentPromptRequest,
  AgentPromptResult,
  AgentProviderDescriptor,
  AgentSlotSnapshot,
  NormalizedAgentEvent,
} from "@app/platform-agent/common";

export type {
  AgentInitOutcome,
  AgentPromptRequest,
  AgentPromptResult,
  AgentProviderDescriptor,
  AgentSlotSnapshot,
  NormalizedAgentEvent,
};

export async function agentSlotSnapshot(): Promise<AgentSlotSnapshot> {
  return invoke<AgentSlotSnapshot>("agent:slot-snapshot");
}

export async function agentSlotList(): Promise<readonly AgentProviderDescriptor[]> {
  return invoke<readonly AgentProviderDescriptor[]>("agent:slot-list");
}

export async function agentSlotSelect(
  providerId: string | null,
  reason?: string,
): Promise<AgentSlotSnapshot> {
  return invoke<AgentSlotSnapshot>("agent:slot-select", {
    providerId,
    ...(reason !== undefined ? { reason } : {}),
  });
}

export async function agentSlotInit(cwd?: string): Promise<AgentInitOutcome> {
  return invoke<AgentInitOutcome>("agent:slot-init", cwd ? { cwd } : {});
}

export async function agentSlotPrompt(request: AgentPromptRequest): Promise<AgentPromptResult> {
  return invoke<AgentPromptResult>("agent:slot-prompt", request);
}

export function onAgentSlotEvent(
  handler: (event: NormalizedAgentEvent) => void,
): Promise<() => void> {
  return listen<NormalizedAgentEvent>("app://agent-slot-event", (ev) => {
    if (ev?.payload) handler(ev.payload);
  });
}
