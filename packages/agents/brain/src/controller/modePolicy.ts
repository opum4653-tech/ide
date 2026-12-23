/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Mastra (`mastracode/sdk/src/agents/modes/`):
 *  Copyright (c) 2025 Kepler Software, Inc. — Licensed under the Apache License 2.0.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { BrainAgentMode } from "../../../../../src/app/platform/agent/common/brainTypes";
import { coreToolsForMode, filterToolsForMode, type AgentExecutionMode } from "../../../tools/src/router/catalog";

export function toExecutionMode(mode: BrainAgentMode | AgentExecutionMode): AgentExecutionMode {
  if (mode === "build") return "agent";
  if (mode === "explore") return "ask";
  return mode;
}

export function toBrainMode(mode: AgentExecutionMode | BrainAgentMode): BrainAgentMode {
  if (mode === "agent" || mode === "debug" || mode === "build") return "build";
  if (mode === "ask" || mode === "explore") return "explore";
  return "plan";
}

export function resolveAllowedToolsForMode(
  allToolNames: readonly string[],
  mode: BrainAgentMode | AgentExecutionMode,
): string[] {
  const execMode = toExecutionMode(mode);
  const filtered = filterToolsForMode(allToolNames, execMode);
  if (filtered.length > 0) return filtered;
  return coreToolsForMode(execMode);
}

export function applyBrainModeToExtension(
  pi: ExtensionAPI,
  mode: BrainAgentMode | AgentExecutionMode,
): string[] {
  const api = pi as unknown as {
    getAllTools?: () => Array<{ name: string }>;
    setActiveTools?: (names: string[]) => void;
  };
  if (typeof api.getAllTools !== "function" || typeof api.setActiveTools !== "function") {
    return [];
  }
  const allNames = api.getAllTools().map((t) => t.name);
  const allowed = resolveAllowedToolsForMode(allNames, mode);
  api.setActiveTools(allowed);
  return allowed;
}
