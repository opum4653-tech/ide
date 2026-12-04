/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";

import {
  blockGoal,
  clearGoal,
  createGoal,
  editGoal,
  getGoal,
  listAllGoals,
  searchGoalsByObjective,
  transitionGoal,
  advanceGoalRounds,
  bumpGoalRevision,
  aggregateGoalStats,
  sessionAggregateStats,
  sessionKey,
} from "./state";

export type { DshGoalRecord } from "./state";

export default function createDshGoalsExtension(): ExtensionFactory;
export default function createDshGoalsExtension(api: ExtensionAPI): void;
export default function createDshGoalsExtension(api?: ExtensionAPI): ExtensionFactory | void {
  const register = (target: ExtensionAPI): void => {
    const carrier: unknown = (target as unknown as {
      context?: { get?: (name: string) => unknown };
    }).context?.get?.("sessionFallbackKey");
    const fallback = typeof carrier === "string" ? carrier : "current";

    registerGoalCommands(target, carrier, fallback);
  };
  if (api && typeof (api as unknown as { registerCommand?: unknown }).registerCommand === "function") {
    register(api);
    return;
  }
  return register;
}

export function createDshGoalsExtensionForSession(sessionId: string): ExtensionFactory {
  return (_api: ExtensionAPI): void => {

    const carrier = { sessionId };
    const fallback = sessionKey(carrier, "current");
    registerGoalCommands(_api, carrier, fallback);
  };
}

function registerGoalCommands(api: ExtensionAPI, carrier: unknown, fallback: string): void {
  const commands = api as unknown as {
    registerCommand?: (spec: {
      name: string;
      description: string;
      handler: (args: unknown) => Promise<unknown> | unknown;
    }) => void;
  };

  commands.registerCommand?.({
    name: "goals.get",
    description: "Return the current DSH goal for the active session (or undefined).",
    handler: async () => getGoal(carrier, fallback),
  });

  commands.registerCommand?.({
    name: "goals.list",
    description: "List all DSH goals across every session, optionally filtered by phase.",
    handler: async (args) => {
      const typed = (args ?? {}) as { phase?: "active" | "paused" | "blocked" | "complete" };
      return listAllGoals(typed.phase ? { phase: typed.phase } : undefined);
    },
  });

  commands.registerCommand?.({
    name: "goals.search",
    description: "Search goals across every session by case-insensitive substring of objective (Phase C.3).",
    handler: async (args) => {
      const typed = (args ?? {}) as { query?: string; phase?: "active" | "paused" | "blocked" | "complete" };
      const query = typeof typed.query === "string" ? typed.query : "";
      return searchGoalsByObjective(query, typed.phase ? { phase: typed.phase } : undefined);
    },
  });

  commands.registerCommand?.({
    name: "goals.create",
    description: "Create a new DSH goal for the active session.",
    handler: async (args) => createGoal(carrier, fallback, (args ?? {}) as { objective?: string; maxGoalRounds?: number }),
  });

  commands.registerCommand?.({
    name: "goals.edit",
    description: "Edit an existing DSH goal's objective.",
    handler: async (args) => editGoal(carrier, fallback, (args ?? {}) as { id?: string; revision?: number }, (args ?? {}) as { objective?: string }),
  });

  commands.registerCommand?.({
    name: "goals.pause",
    description: "Pause an active DSH goal.",
    handler: async (args) => transitionGoal(carrier, fallback, (args ?? {}) as { id?: string; revision?: number }, "paused"),
  });

  commands.registerCommand?.({
    name: "goals.resume",
    description: "Resume a paused DSH goal.",
    handler: async (args) => transitionGoal(carrier, fallback, (args ?? {}) as { id?: string; revision?: number }, "active"),
  });

  commands.registerCommand?.({
    name: "goals.complete",
    description: "Complete an active DSH goal.",
    handler: async (args) => transitionGoal(carrier, fallback, (args ?? {}) as { id?: string; revision?: number }, "complete"),
  });

  commands.registerCommand?.({
    name: "goals.blocked",
    description: "Mark a DSH goal as blocked with a reason.",
    handler: async (args) => {
      const typed = (args ?? {}) as { id?: string; revision?: number; reason?: string };
      return blockGoal(carrier, fallback, typed, typed.reason ?? "");
    },
  });

  commands.registerCommand?.({
    name: "goals.clear",
    description: "Clear a DSH goal from the active session.",
    handler: async (args) => clearGoal(carrier, fallback, (args ?? {}) as { id?: string; revision?: number }),
  });

  commands.registerCommand?.({
    name: "goals.advance-rounds",
    description: "Increment the goal's roundsStarted counter; rejects on revision conflict or complete phase (Phase C.3).",
    handler: async (args) => {
      const typed = (args ?? {}) as { id?: string; revision?: number };
      return advanceGoalRounds(carrier, fallback, typed);
    },
  });

  commands.registerCommand?.({
    name: "goals.bump-revision",
    description: "Bump the goal's revision without changing state (Phase C.3 follow-up). Useful for optimistic-concurrency conflict detection.",
    handler: async (args) => {
      const typed = (args ?? {}) as { id?: string; revision?: number };
      return bumpGoalRevision(carrier, fallback, typed);
    },
  });

  commands.registerCommand?.({
    name: "goals.stats",
    description: "Return aggregate goal stats across every session (Phase C.3 follow-up).",
    handler: async () => aggregateGoalStats(),
  });

  commands.registerCommand?.({
    name: "goals.stats-combined",
    description: "Return combined goals + feedback aggregate stats (Phase C.3 follow-up). One call instead of two.",
    handler: async () => sessionAggregateStats(),
  });
}
