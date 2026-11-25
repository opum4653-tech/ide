 















import type { AgentHostState } from "../_state-shape";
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
} from "../pi-session-capabilities";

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
