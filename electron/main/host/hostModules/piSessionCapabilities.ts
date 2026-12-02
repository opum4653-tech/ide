/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  SessionManager,
  type AgentSession,
} from "@earendil-works/pi-coding-agent";
import type { ThinkingLevel } from "@earendil-works/pi-agent-core";

import { type AgentHostState } from "./stateShape";

export type CapabilityError =
  | { ok: false; error: "no-active-session" }
  | { ok: false; error: string; cause?: unknown };

export interface PiSessionCapabilitiesDeps {
  state: AgentHostState;
  cwd: () => string;
  piSessionDir: (cwd: string) => string;
}

function requireSession(state: AgentHostState): AgentSession {
  if (!state.session) {
    const err: CapabilityError = { ok: false, error: "no-active-session" };
    throw err;
  }
  return state.session;
}

export function compactSession(deps: PiSessionCapabilitiesDeps, customInstructions?: string) {
  const session = requireSession(deps.state);
  return session.compact(customInstructions);
}

export function setAutoCompactionEnabled(deps: PiSessionCapabilitiesDeps, enabled: boolean): void {
  requireSession(deps.state).setAutoCompactionEnabled(enabled);
}

export function setAutoRetryEnabled(deps: PiSessionCapabilitiesDeps, enabled: boolean): void {
  requireSession(deps.state).setAutoRetryEnabled(enabled);
}

export function abortRetry(deps: PiSessionCapabilitiesDeps): void {
  requireSession(deps.state).abortRetry();
}

export function abortBash(deps: PiSessionCapabilitiesDeps): void {
  requireSession(deps.state).abortBash();
}

export function setSteeringMode(deps: PiSessionCapabilitiesDeps, mode: "all" | "one-at-a-time"): void {
  requireSession(deps.state).setSteeringMode(mode);
}

export function setFollowUpMode(deps: PiSessionCapabilitiesDeps, mode: "all" | "one-at-a-time"): void {
  requireSession(deps.state).setFollowUpMode(mode);
}

export function getSessionStats(deps: PiSessionCapabilitiesDeps) {
  return requireSession(deps.state).getSessionStats();
}

export function getAvailableThinkingLevels(deps: PiSessionCapabilitiesDeps): ThinkingLevel[] {
  return requireSession(deps.state).getAvailableThinkingLevels();
}

export async function forkSession(deps: PiSessionCapabilitiesDeps, entryId: string) {
  const { state, cwd, piSessionDir } = deps;
  const session = requireSession(state);
  const sourcePath = session.sessionManager.getSessionFile();
  if (!sourcePath) {
    return { ok: false, error: "source-session-has-no-file" } as const;
  }
  const activeCwd = cwd();
  const newManager = SessionManager.forkFrom(sourcePath, activeCwd, piSessionDir(activeCwd));
  const newSessionPath = newManager.getSessionFile();
  if (!newSessionPath) {
    return { ok: false, error: "fork-did-not-return-session-file" } as const;
  }

  try {
    newManager.appendCustomEntry("ninide/fork-source", { sourcePath, entryId });
  } catch (error) {
     
    console.warn("[ninide] forkSession: failed to append fork-source entry", error);
  }
  return { ok: true, sessionPath: newSessionPath, entryId } as const;
}

export function getSessionTree(deps: PiSessionCapabilitiesDeps) {
  const session = deps.state.session;
  if (!session) return [];
  return SessionManager.open(session.sessionManager.getSessionFile() ?? "").getTree();
}

export function getCompactionSettings(deps: PiSessionCapabilitiesDeps) {
  const session = requireSession(deps.state);

  return (session as unknown as { compactionSettings?: unknown }).compactionSettings ?? null;
}
