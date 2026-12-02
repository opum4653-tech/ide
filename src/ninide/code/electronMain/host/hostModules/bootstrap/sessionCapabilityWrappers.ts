/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AgentHostState } from "../stateShape";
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
} from "../piSessionCapabilities";

export interface SessionCapabilityDeps {
  state: AgentHostState;
  piSessionDir: (cwd: string) => string;
}

export function buildSessionCapabilityWrappers(deps: SessionCapabilityDeps) {
  const ctx = () => ({ state: deps.state, cwd: () => deps.state.cwd ?? process.cwd(), piSessionDir: deps.piSessionDir });
  return {
    compact: (customInstructions?: string) => compactSession(ctx(), customInstructions),
    setAutoCompaction: (enabled: boolean) => setAutoCompactionEnabled(ctx(), enabled),
    setAutoRetry: (enabled: boolean) => setAutoRetryEnabled(ctx(), enabled),
    abortRetry: () => abortRetry(ctx()),
    abortBash: () => abortBash(ctx()),
    setSteeringMode: (mode: "all" | "one-at-a-time") => setSteeringMode(ctx(), mode),
    setFollowUpMode: (mode: "all" | "one-at-a-time") => setFollowUpMode(ctx(), mode),
    getSessionStats: () => getSessionStats(ctx()),
    getAvailableThinkingLevels: () => getAvailableThinkingLevels(ctx()) as string[],
    forkSession: (entryId: string) => forkSession(ctx(), entryId),
    getSessionTree: () => getSessionTree(ctx()),
    getCompactionSettings: () => getCompactionSettings(ctx()),
  };
}
