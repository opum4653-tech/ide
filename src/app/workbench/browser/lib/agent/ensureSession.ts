/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from "@app/nls";
import { ninsorAgentNewSession } from "@app/contract/ninsorAgentClient";
import { useSessionStore } from "@app/state/sessionStore";
import { useSessionsStore } from "@/stores/sessionsStore";

export async function ensureSession(): Promise<string> {
  const existing = useSessionStore.getState().sessionId;
  if (existing) return existing;

  const cwd = useSessionsStore.getState().homeCwd;
  if (!cwd) throw new Error(localize("session.missingCwd", "Session is not ready (missing working directory). Start a task first."));

  const sessionId = await ninsorAgentNewSession(cwd);
  useSessionsStore.getState().setCurrent(sessionId);
  useSessionsStore.getState().upsert({ sessionId, title: localize("session.newTaskTitle", "New Task"), cwd, status: "completed" });
  useSessionStore.getState().setSession(sessionId);
  return sessionId;
}
