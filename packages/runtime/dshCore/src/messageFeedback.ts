/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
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
  const commands = api as unknown as {
    registerCommand?: (spec: {
      name: string;
      description: string;
      handler: (args: unknown) => Promise<unknown> | unknown;
    }) => void;
  };

  commands.registerCommand?.({
    name: "feedback.list",
    description: "List message-feedback entries for the active session.",
    handler: async (args) => listFeedbackEntries((args ?? {}) as { sessionId?: string }, fallback),
  });

  commands.registerCommand?.({
    name: "feedback.stats",
    description: "Return message-feedback surface stats: { sessions, entries } across every session.",
    handler: async () => ({
      sessions: feedbackSessionCount(),
      entries: feedbackEntryCount(),
    }),
  });

  commands.registerCommand?.({
    name: "feedback.search",
    description: "Search feedback entries by case-insensitive substring of rating or note (Phase C.3).",
    handler: async (args) => {
      const typed = (args ?? {}) as { query?: string; sessionId?: string };
      const query = typeof typed.query === "string" ? typed.query : "";
      return searchFeedbackEntries(
        query,
        typed.sessionId ? { sessionId: typed.sessionId } : undefined,
      );
    },
  });

  commands.registerCommand?.({
    name: "feedback.session-summary",
    description: "Return the goal (if any) + feedback entries for the active session in a single call (Phase C.3).",
    handler: async () => sessionSummary(carrier, fallback),
  });

  commands.registerCommand?.({
    name: "feedback.bulk-put",
    description: "Atomically put multiple feedback entries for the active session in one transaction (Phase C.3 follow-up).",
    handler: async (args) => {
      const typed = (args ?? {}) as { entries?: Array<{ messageId: string; rating: string; note?: string; ifVersion?: number | null }> };
      return bulkPutFeedbackEntries(typed.entries ?? [], fallback);
    },
  });

  commands.registerCommand?.({
    name: "feedback.put",
    description: "Submit a message-feedback entry.",
    handler: async (args) => putFeedbackEntry((args ?? {}) as {
      sessionId?: string;
      messageId: string;
      rating: string;
      note?: string;
      ifVersion?: number | null;
    }, fallback),
  });

  commands.registerCommand?.({
    name: "feedback.delete",
    description: "Delete a message-feedback entry.",
    handler: async (args) => deleteFeedbackEntry((args ?? {}) as {
      sessionId?: string;
      messageId: string;
      ifVersion?: number | null;
    }, fallback),
  });
}
