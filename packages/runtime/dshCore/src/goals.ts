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
  registerDshCommand,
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

  const reg = (
    name: string,
    description: string,
    handler: (args: unknown) => Promise<unknown> | unknown,
  ): void => registerDshCommand(api, name, description, handler);

  reg("goals.get", "Return the current DSH goal for the active session (or undefined).", async () => {
    const remotes = getRemotes();
    if (remotes?.goalsGet) return remotes.goalsGet(targetAgent);
    return getGoal(carrier, fallback);
  });

  reg("goals.list", "List all DSH goals across every session, optionally filtered by phase.", async (args) => {
    const typed = (args ?? {}) as { phase?: "active" | "paused" | "blocked" | "complete" };
    return listAllGoals(typed.phase ? { phase: typed.phase } : undefined);
  });

  reg("goals.search", "Search goals across every session by case-insensitive substring of objective (Phase C.3).", async (args) => {
    const typed = (args ?? {}) as { query?: string; phase?: "active" | "paused" | "blocked" | "complete" };
    const query = typeof typed.query === "string" ? typed.query : "";
    return searchGoalsByObjective(query, typed.phase ? { phase: typed.phase } : undefined);
  });

  reg("goals.create", "Create a new DSH goal for the active session.", async (args) => {
    const req = (args ?? {}) as { objective?: string; maxGoalRounds?: number };
    const remotes = getRemotes();
    if (remotes?.goalsCreate) return remotes.goalsCreate(targetAgent, req);
    return createGoal(carrier, fallback, req);
  });

  reg("goals.edit", "Edit an existing DSH goal's objective.", async (args) => {
    const ref = (args ?? {}) as { id?: string; revision?: number };
    const patch = (args ?? {}) as { objective?: string };
    const remotes = getRemotes();
    if (remotes?.goalsEdit) return remotes.goalsEdit(targetAgent, ref, patch);
    return editGoal(carrier, fallback, ref, patch);
  });

  reg("goals.pause", "Pause an active DSH goal.", async (args) => {
    const ref = (args ?? {}) as { id?: string; revision?: number };
    const remotes = getRemotes();
    if (remotes?.goalsPause) return remotes.goalsPause(targetAgent, ref);
    return transitionGoal(carrier, fallback, ref, "paused");
  });

  reg("goals.resume", "Resume a paused DSH goal.", async (args) => {
    const ref = (args ?? {}) as { id?: string; revision?: number };
    const remotes = getRemotes();
    if (remotes?.goalsResume) return remotes.goalsResume(targetAgent, ref);
    return transitionGoal(carrier, fallback, ref, "active");
  });

  reg("goals.complete", "Complete an active DSH goal.", async (args) => {
    const ref = (args ?? {}) as { id?: string; revision?: number };
    const remotes = getRemotes();
    if (remotes?.goalsComplete) return remotes.goalsComplete(targetAgent, ref);
    return transitionGoal(carrier, fallback, ref, "complete");
  });

  reg("goals.blocked", "Mark a DSH goal as blocked with a reason.", async (args) => {
    const typed = (args ?? {}) as { id?: string; revision?: number; reason?: string };
    const remotes = getRemotes();
    if (remotes?.goalsBlocked) return remotes.goalsBlocked(targetAgent, typed, typed.reason ?? "");
    return blockGoal(carrier, fallback, typed, typed.reason ?? "");
  });

  reg("goals.clear", "Clear a DSH goal from the active session.", async (args) => {
    const ref = (args ?? {}) as { id?: string; revision?: number };
    const remotes = getRemotes();
    if (remotes?.goalsClear) return remotes.goalsClear(targetAgent, ref);
    return clearGoal(carrier, fallback, ref);
  });

  reg(
    "goals.advance-rounds",
    "Increment the goal's roundsStarted counter; rejects on revision conflict or complete phase (Phase C.3).",
    async (args) => {
      const typed = (args ?? {}) as { id?: string; revision?: number };
      return advanceGoalRounds(carrier, fallback, typed);
    },
  );

  reg(
    "goals.bump-revision",
    "Bump the goal's revision without changing state (Phase C.3 follow-up). Useful for optimistic-concurrency conflict detection.",
    async (args) => {
      const typed = (args ?? {}) as { id?: string; revision?: number };
      return bumpGoalRevision(carrier, fallback, typed);
    },
  );

  reg("goals.stats", "Return aggregate goal stats across every session (Phase C.3 follow-up).", async () =>
    aggregateGoalStats(),
  );

  reg(
    "goals.stats-combined",
    "Return combined goals + feedback aggregate stats (Phase C.3 follow-up). One call instead of two.",
    async () => sessionAggregateStats(),
  );
}
