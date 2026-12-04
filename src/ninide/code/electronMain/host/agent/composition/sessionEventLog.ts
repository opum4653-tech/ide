/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { join } from "node:path";

import { SessionEventLog } from "../../../session/sessionEventLog";
import { type AgentHostState } from "../mainAgent/core/stateShape";
import { piHome } from "../mainAgent/core/hostPaths";

export async function bootstrapSessionEventLog(
  state: AgentHostState,
  cwd: string,
): Promise<SessionEventLog> {
  const sessionEventLog = new SessionEventLog({
    databasePath: join(piHome(), "ninide-events.jsonl"),
  });
  await sessionEventLog.load();
  state.sessionEventLog = sessionEventLog;
  state.cwd = cwd;
  state.eventSequence = sessionEventLog.lastSequence();
  state.sessionSequences = new Map();
  return sessionEventLog;
}
