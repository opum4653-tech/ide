/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";

import {
  bulkPutFeedbackEntries,
  deleteFeedbackEntry,
  feedbackEntryCount,
  feedbackSessionCount,
  listFeedbackEntries,
  putFeedbackEntry,
  registerDshCommand,
  searchFeedbackEntries,
  sessionKey,
  sessionSummary,
} from "./state";

export type { DshFeedbackEntry } from "./state";

export function createDshMessageFeedbackExtensionForSession(sessionId: string): ExtensionFactory {
  return (_api: ExtensionAPI): void => {
    const carrier = { sessionId };
    const fallback = sessionKey(carrier, "current");
    registerFeedbackCommands(_api, carrier, fallback);
  };
}

export default function createDshMessageFeedbackExtension(): ExtensionFactory;
export default function createDshMessageFeedbackExtension(api: ExtensionAPI): void;
export default function createDshMessageFeedbackExtension(api?: ExtensionAPI): ExtensionFactory | void {
  const register = (target: ExtensionAPI): void => {
    const carrier: unknown = (target as unknown as {
      context?: { get?: (name: string) => unknown };
    }).context?.get?.("sessionFallbackKey");
    const fallback = typeof carrier === "string" ? carrier : "current";
    registerFeedbackCommands(target, carrier, fallback);
  };
  if (api && typeof (api as unknown as { registerCommand?: unknown }).registerCommand === "function") {
    register(api);
    return;
  }
  return register;
}

function registerFeedbackCommands(api: ExtensionAPI, carrier: unknown, fallback: string): void {
  const reg = (
    name: string,
    description: string,
    handler: (args: unknown) => Promise<unknown> | unknown,
  ): void => registerDshCommand(api, name, description, handler);

  reg("feedback.list", "List message-feedback entries for the active session.", async (args) =>
    listFeedbackEntries((args ?? {}) as { sessionId?: string }, fallback),
  );

  reg("feedback.stats", "Return message-feedback surface stats: { sessions, entries } across every session.", async () => ({
    sessions: feedbackSessionCount(),
    entries: feedbackEntryCount(),
  }));

  reg(
    "feedback.search",
    "Search feedback entries by case-insensitive substring of rating or note (Phase C.3).",
    async (args) => {
      const typed = (args ?? {}) as { query?: string; sessionId?: string };
      const query = typeof typed.query === "string" ? typed.query : "";
      return searchFeedbackEntries(
        query,
        typed.sessionId ? { sessionId: typed.sessionId } : undefined,
      );
    },
  );

  reg(
    "feedback.session-summary",
    "Return the goal (if any) + feedback entries for the active session in a single call (Phase C.3).",
    async () => sessionSummary(carrier, fallback),
  );

  reg(
    "feedback.bulk-put",
    "Atomically put multiple feedback entries for the active session in one transaction (Phase C.3 follow-up).",
    async (args) => {
      const typed = (args ?? {}) as { entries?: Array<{ messageId: string; rating: string; note?: string; ifVersion?: number | null }> };
      return bulkPutFeedbackEntries(typed.entries ?? [], fallback);
    },
  );

  reg("feedback.put", "Submit a message-feedback entry.", async (args) =>
    putFeedbackEntry((args ?? {}) as {
      sessionId?: string;
      messageId: string;
      rating: string;
      note?: string;
      ifVersion?: number | null;
    }, fallback),
  );

  reg("feedback.delete", "Delete a message-feedback entry.", async (args) =>
    deleteFeedbackEntry((args ?? {}) as {
      sessionId?: string;
      messageId: string;
      ifVersion?: number | null;
    }, fallback),
  );
}
