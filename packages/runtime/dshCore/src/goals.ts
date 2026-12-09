/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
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

interface DshGoalRemotes {
  goalsGet?: (agent: unknown) => Promise<unknown> | unknown;
  goalsCreate?: (agent: unknown, request: { objective?: string; maxGoalRounds?: number }) => Promise<unknown> | unknown;
  goalsEdit?: (agent: unknown, ref: { id?: string; revision?: number }, patch: { objective?: string }) => Promise<unknown> | unknown;
  goalsPause?: (agent: unknown, ref: { id?: string; revision?: number }) => Promise<unknown> | unknown;
  goalsResume?: (agent: unknown, ref: { id?: string; revision?: number }) => Promise<unknown> | unknown;
  goalsComplete?: (agent: unknown, ref: { id?: string; revision?: number }) => Promise<unknown> | unknown;
  goalsBlocked?: (agent: unknown, ref: { id?: string; revision?: number }, reason: string) => Promise<unknown> | unknown;
  goalsClear?: (agent: unknown, ref: { id?: string; revision?: number }) => Promise<unknown> | unknown;
}

function registerGoalCommands(api: ExtensionAPI, carrier: unknown, fallback: string): void {
  const getRemotes = (): DshGoalRemotes | undefined =>
    (api as unknown as { context?: { get?: (name: string) => unknown } }).context?.get?.("dshRemotes") as DshGoalRemotes | undefined;
  const targetAgent = carrier ?? fallback;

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
    handler: async () => {
      const remotes = getRemotes();
      if (remotes?.goalsGet) return remotes.goalsGet(targetAgent);
      return getGoal(carrier, fallback);
    },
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
    handler: async (args) => {
      const req = (args ?? {}) as { objective?: string; maxGoalRounds?: number };
      const remotes = getRemotes();
      if (remotes?.goalsCreate) return remotes.goalsCreate(targetAgent, req);
      return createGoal(carrier, fallback, req);
    },
  });

  commands.registerCommand?.({
    name: "goals.edit",
    description: "Edit an existing DSH goal's objective.",
    handler: async (args) => {
      const ref = (args ?? {}) as { id?: string; revision?: number };
      const patch = (args ?? {}) as { objective?: string };
      const remotes = getRemotes();
      if (remotes?.goalsEdit) return remotes.goalsEdit(targetAgent, ref, patch);
      return editGoal(carrier, fallback, ref, patch);
    },
  });

  commands.registerCommand?.({
    name: "goals.pause",
    description: "Pause an active DSH goal.",
    handler: async (args) => {
      const ref = (args ?? {}) as { id?: string; revision?: number };
      const remotes = getRemotes();
      if (remotes?.goalsPause) return remotes.goalsPause(targetAgent, ref);
      return transitionGoal(carrier, fallback, ref, "paused");
    },
  });

  commands.registerCommand?.({
    name: "goals.resume",
    description: "Resume a paused DSH goal.",
    handler: async (args) => {
      const ref = (args ?? {}) as { id?: string; revision?: number };
      const remotes = getRemotes();
      if (remotes?.goalsResume) return remotes.goalsResume(targetAgent, ref);
      return transitionGoal(carrier, fallback, ref, "active");
    },
  });

  commands.registerCommand?.({
    name: "goals.complete",
    description: "Complete an active DSH goal.",
    handler: async (args) => {
      const ref = (args ?? {}) as { id?: string; revision?: number };
      const remotes = getRemotes();
      if (remotes?.goalsComplete) return remotes.goalsComplete(targetAgent, ref);
      return transitionGoal(carrier, fallback, ref, "complete");
    },
  });

  commands.registerCommand?.({
    name: "goals.blocked",
    description: "Mark a DSH goal as blocked with a reason.",
    handler: async (args) => {
      const typed = (args ?? {}) as { id?: string; revision?: number; reason?: string };
      const remotes = getRemotes();
      if (remotes?.goalsBlocked) return remotes.goalsBlocked(targetAgent, typed, typed.reason ?? "");
      return blockGoal(carrier, fallback, typed, typed.reason ?? "");
    },
  });

  commands.registerCommand?.({
    name: "goals.clear",
    description: "Clear a DSH goal from the active session.",
    handler: async (args) => {
      const ref = (args ?? {}) as { id?: string; revision?: number };
      const remotes = getRemotes();
      if (remotes?.goalsClear) return remotes.goalsClear(targetAgent, ref);
      return clearGoal(carrier, fallback, ref);
    },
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
