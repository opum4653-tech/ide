/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { join } from "node:path";

import { SessionEventLog } from "../sessions/sessionEventLog";
import { type AgentHostState } from "./stateShape";
import { ninsorAgentHome } from "./agentPaths";

export async function bootstrapSessionEventLog(
  state: AgentHostState,
  cwd: string,
): Promise<SessionEventLog> {
  const sessionEventLog = new SessionEventLog({
    databasePath: join(ninsorAgentHome(), "app-events.jsonl"),
  });
  await sessionEventLog.load();
  state.sessionEventLog = sessionEventLog;
  state.cwd = cwd;
  state.eventSequence = sessionEventLog.lastSequence();
  state.sessionSequences = new Map();
  return sessionEventLog;
}
