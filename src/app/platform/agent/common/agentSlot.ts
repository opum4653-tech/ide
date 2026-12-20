/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AgentInitResult } from "./agentBridge";

export {
  AgentSlotRegistry,
  type AgentInitOutcome,
  type AgentPromptRequest,
  type AgentPromptResult,
  type AgentProviderCapabilitySet,
  type AgentProviderDescriptor,
  type AgentProviderFactory,
  type AgentSessionSummary,
  type AgentSlotSnapshot,
  type AgentSlotStatus,
  type IAgentRuntimeProvider,
  type NormalizedAgentEvent,
  type ThinkingLevel,
} from "@app/agent/protocol";

export function resolveDisabledAgentInitResult(cwd?: string, reason?: string): AgentInitResult {
  return {
    ok: true,
    noAgentActive: true,
    providerId: null,
    cwd: cwd ?? "",
    auth: {
      ready: false,
      hasAuthFile: false,
      providers: [],
      reason: reason ?? "Standalone workspace mode (no AI agent attached)",
    },
  };
}
