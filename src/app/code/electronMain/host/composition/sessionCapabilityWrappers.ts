/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AgentHostState } from "../../../../platform/agent/node/host/core/stateShape";
import { defaultAgentWorkspaceDir } from "../../../../platform/agent/node/host/core/hostPaths";
import {
  compactSession,
  setAutoCompactionEnabled,
  setAutoRetryEnabled,
  abortRetry,
  abortBash,
  setSteeringMode,
  setFollowUpMode,
  getSessionStats,
  getAvailableThinkingLevels,
  forkSession,
  getSessionTree,
  getCompactionSettings,
} from "../plugins/ninsorAgentSessionCapabilities";

export interface SessionCapabilityDeps {
  state: AgentHostState;
  ninsorAgentSessionDir: (cwd: string) => string;
}

export function buildSessionCapabilityWrappers(deps: SessionCapabilityDeps) {
  const ctx = () => ({ state: deps.state, cwd: () => deps.state.cwd ?? defaultAgentWorkspaceDir(), ninsorAgentSessionDir: deps.ninsorAgentSessionDir });
  return {
    compact: (customInstructions?: string, sessionId?: string) => compactSession(ctx(), customInstructions, sessionId),
    setAutoCompaction: (enabled: boolean, sessionId?: string) => setAutoCompactionEnabled(ctx(), enabled, sessionId),
    setAutoRetry: (enabled: boolean, sessionId?: string) => setAutoRetryEnabled(ctx(), enabled, sessionId),
    abortRetry: (sessionId?: string) => abortRetry(ctx(), sessionId),
    abortBash: (sessionId?: string) => abortBash(ctx(), sessionId),
    setSteeringMode: (mode: "all" | "one-at-a-time", sessionId?: string) => setSteeringMode(ctx(), mode, sessionId),
    setFollowUpMode: (mode: "all" | "one-at-a-time", sessionId?: string) => setFollowUpMode(ctx(), mode, sessionId),
    getSessionStats: (sessionId?: string) => getSessionStats(ctx(), sessionId),
    getAvailableThinkingLevels: (sessionId?: string) => getAvailableThinkingLevels(ctx(), sessionId) as string[],
    forkSession: (entryId: string, sessionId?: string) => forkSession(ctx(), entryId, sessionId),
    getSessionTree: (sessionId?: string) => getSessionTree(ctx(), sessionId),
    getCompactionSettings: (sessionId?: string) => getCompactionSettings(ctx(), sessionId),
  };
}
