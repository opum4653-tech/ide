/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { join } from "node:path";

import { SessionEventLog } from "../../session/sessionEventLog";
import { type AgentHostState } from "../../../../platform/agent/node/host/core/stateShape";
import { ninsorAgentHome } from "../../../../platform/agent/node/host/core/hostPaths";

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
