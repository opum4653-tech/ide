/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AgentHostState } from "../stateShape";
import { piSessionDir } from "../hostPaths";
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

function makeCwd(state: AgentHostState): () => string {
  return () => state.cwd ?? process.cwd();
}

export function buildCompactionFacade(state: AgentHostState) {
  const deps = { state, cwd: makeCwd(state), piSessionDir };
  return {
    compact: (customInstructions?: string) => compactSession(deps, customInstructions),
    setAutoCompaction: (enabled: boolean) => setAutoCompactionEnabled(deps, enabled),
    setAutoRetry: (enabled: boolean) => setAutoRetryEnabled(deps, enabled),
    abortRetry: () => abortRetry(deps),
    abortBash: () => abortBash(deps),
    setSteeringMode: (mode: "all" | "one-at-a-time") => setSteeringMode(deps, mode),
    setFollowUpMode: (mode: "all" | "one-at-a-time") => setFollowUpMode(deps, mode),
    getSessionStats: () => getSessionStats(deps),
    getAvailableThinkingLevels: (): string[] => getAvailableThinkingLevels(deps) as string[],
    forkSession: (entryId: string) => forkSession(deps, entryId),
    getSessionTree: () => getSessionTree(deps),
    getCompactionSettings: () => getCompactionSettings(deps),
  };
}
