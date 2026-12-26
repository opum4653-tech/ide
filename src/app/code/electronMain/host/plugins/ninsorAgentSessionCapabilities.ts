/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  SessionManager,
  type AgentSession,
} from "@earendil-works/pi-coding-agent";
import type { ThinkingLevel } from "@earendil-works/pi-agent-core";

import { type AgentHostState } from "../../../../platform/agent/node/host/core/stateShape";

export type CapabilityError =
  | { ok: false; error: "no-active-session" }
  | { ok: false; error: string; cause?: unknown };

export interface NinsorAgentSessionCapabilitiesDeps {
  state: AgentHostState;
  cwd: () => string;
  ninsorAgentSessionDir: (cwd: string) => string;
}

function resolveSessionOrNull(state: AgentHostState, sessionId?: string): AgentSession | null {
  if (sessionId) {
    const resolved = state.resolveSession?.(sessionId);
    if (resolved) return resolved;
    return state.session?.sessionId === sessionId ? state.session : null;
  }
  return state.session;
}

function requireSession(state: AgentHostState, sessionId?: string): AgentSession {
  const session = resolveSessionOrNull(state, sessionId);
  if (!session) {
    const err: CapabilityError = {
      ok: false,
      error: sessionId ? `session-not-loaded: ${sessionId}` : "no-active-session",
    };
    throw err;
  }
  return session;
}

export function compactSession(deps: NinsorAgentSessionCapabilitiesDeps, customInstructions?: string, sessionId?: string) {
  const session = requireSession(deps.state, sessionId);
  return session.compact(customInstructions);
}

export function setAutoCompactionEnabled(deps: NinsorAgentSessionCapabilitiesDeps, enabled: boolean, sessionId?: string): void {
  requireSession(deps.state, sessionId).setAutoCompactionEnabled(enabled);
}

export function setAutoRetryEnabled(deps: NinsorAgentSessionCapabilitiesDeps, enabled: boolean, sessionId?: string): void {
  requireSession(deps.state, sessionId).setAutoRetryEnabled(enabled);
}

export function abortRetry(deps: NinsorAgentSessionCapabilitiesDeps, sessionId?: string): void {
  requireSession(deps.state, sessionId).abortRetry();
}

export function abortBash(deps: NinsorAgentSessionCapabilitiesDeps, sessionId?: string): void {
  requireSession(deps.state, sessionId).abortBash();
}

export function setSteeringMode(deps: NinsorAgentSessionCapabilitiesDeps, mode: "all" | "one-at-a-time", sessionId?: string): void {
  requireSession(deps.state, sessionId).setSteeringMode(mode);
}

export function setFollowUpMode(deps: NinsorAgentSessionCapabilitiesDeps, mode: "all" | "one-at-a-time", sessionId?: string): void {
  requireSession(deps.state, sessionId).setFollowUpMode(mode);
}

export function getSessionStats(deps: NinsorAgentSessionCapabilitiesDeps, sessionId?: string) {
  return requireSession(deps.state, sessionId).getSessionStats();
}

export function getAvailableThinkingLevels(deps: NinsorAgentSessionCapabilitiesDeps, sessionId?: string): ThinkingLevel[] {
  return requireSession(deps.state, sessionId).getAvailableThinkingLevels();
}

export async function forkSession(deps: NinsorAgentSessionCapabilitiesDeps, entryId: string, sessionId?: string) {
  const { state, cwd, ninsorAgentSessionDir } = deps;
  const session = requireSession(state, sessionId);
  const sourcePath = session.sessionManager.getSessionFile();
  if (!sourcePath) {
    return { ok: false, error: "source-session-has-no-file" } as const;
  }
  const activeCwd = (session.sessionManager as { getCwd?: () => string }).getCwd?.() || cwd();
  const newManager = SessionManager.forkFrom(sourcePath, activeCwd, ninsorAgentSessionDir(activeCwd));
  const newSessionPath = newManager.getSessionFile();
  if (!newSessionPath) {
    return { ok: false, error: "fork-did-not-return-session-file" } as const;
  }

  try {
    newManager.appendCustomEntry("app/fork-source", { sourcePath, entryId });
  } catch (error) {

    console.warn("[app] forkSession: failed to append fork-source entry", error);
  }
  return { ok: true, sessionPath: newSessionPath, entryId } as const;
}

export function getSessionTree(deps: NinsorAgentSessionCapabilitiesDeps, sessionId?: string) {
  const session = resolveSessionOrNull(deps.state, sessionId);
  if (!session) return [];
  const file = session.sessionManager.getSessionFile();
  if (!file) return [];
  return SessionManager.open(file).getTree();
}

export function getCompactionSettings(deps: NinsorAgentSessionCapabilitiesDeps, sessionId?: string) {
  const session = requireSession(deps.state, sessionId);

  return (session as unknown as { compactionSettings?: unknown }).compactionSettings ?? null;
}
