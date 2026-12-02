/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useSessionStore } from "@ninide/ui-state/session-store";
import { useSessionsStore } from "@/stores/sessionsStore";

export interface AbandonInFlightStreamOptions {
   
  sessionId: string;

  reason: string;

  status?: "failed" | "completed";

  error?: { message: string; code?: string };
}

export function abandonInFlightStream(
  opts: AbandonInFlightStreamOptions,
): void {
  const { sessionId, reason, status = "failed" } = opts;
  const session = useSessionStore.getState();

  const focusedHere =
    !session.sessionId || !sessionId || session.sessionId === sessionId;
  if (focusedHere) {
    session.abandonStreamingMessage(reason, opts.error);
    session.setStreaming(false);
  }

  useSessionsStore.getState().upsert({ sessionId, status });
}
