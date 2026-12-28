/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { emitRendererEvent, agentHost, ensureAgentHostLoaded } from "./agent/agentHostProxy";
import {
  configureBackgroundEvents,
  listBackgroundSessions,
  markBackgroundRead,
  reconcileBackgroundOnBoot,
  recordBackgroundDetach,
  removeBackgroundSession,
} from "../../../platform/agent/node/sessions/backgroundRegistry";
import { wrapIpcHandler } from "./wrap";
import { optionalString, recordValue, requiredString } from "./validation";

async function resolveSessionDetails(sessionId: string): Promise<{ cwd?: string; title?: string }> {
  try {
    await ensureAgentHostLoaded();
    const session = agentHost.getSession(sessionId) as
      | { sessionManager?: { getSessionName?: () => string | undefined } }
      | null;
    if (!session) return {};
    let title: string | undefined;
    try {
      const name = session.sessionManager?.getSessionName?.();
      if (typeof name === "string" && name.trim()) title = name.trim();
    } catch {
      title = undefined;
    }
    const cwd = agentHost.getSessionCwd(sessionId);
    return { ...(cwd ? { cwd } : {}), ...(title ? { title } : {}) };
  } catch {
    return {};
  }
}

export function registerSessionBackgroundIpc(): void {
  configureBackgroundEvents((channel, payload) => emitRendererEvent(channel, payload));
  reconcileBackgroundOnBoot();

  wrapIpcHandler("sessionBackground:list", async () => ({
    sessions: listBackgroundSessions(),
  }));

  wrapIpcHandler("sessionBackground:detach", async (_e, args: unknown) => {
    const input = recordValue(args, "sessionBackground:detach payload");
    const sessionId = requiredString(input.sessionId, "sessionId");
    const cwd = optionalString(input.cwd, "cwd");
    const title = optionalString(input.title, "title");
    const resolved = !cwd || !title ? await resolveSessionDetails(sessionId) : {};
    const record = recordBackgroundDetach({
      sessionId,
      ...(cwd ?? resolved.cwd ? { cwd: cwd ?? resolved.cwd } : {}),
      ...(title ?? resolved.title ? { title: title ?? resolved.title } : {}),
    });
    return { session: record };
  });

  wrapIpcHandler("sessionBackground:read", async (_e, args: unknown) => {
    const input = recordValue(args, "sessionBackground:read payload");
    const sessionId = requiredString(input.sessionId, "sessionId");
    return { session: markBackgroundRead(sessionId) };
  });

  wrapIpcHandler("sessionBackground:remove", async (_e, args: unknown) => {
    const input = recordValue(args, "sessionBackground:remove payload");
    const sessionId = requiredString(input.sessionId, "sessionId");
    return { removed: removeBackgroundSession(sessionId) };
  });
}
