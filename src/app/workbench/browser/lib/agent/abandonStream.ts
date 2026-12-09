/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useSessionStore } from "@app/ui-state/session-store";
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
  } else {
    session.abandonBackgroundStreaming(sessionId, reason, opts.error);
  }

  useSessionsStore.getState().upsert({ sessionId, status });
}
