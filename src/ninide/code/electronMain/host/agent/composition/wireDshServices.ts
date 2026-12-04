/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Context } from "@ninide/cordis";

import {
  blockGoal,
  clearGoal,
  createGoal,
  editGoal,
  getGoal,
  listFeedbackEntries,
  putFeedbackEntry,
  deleteFeedbackEntry,
  transitionGoal,
  type DshGoalRecord,
  type DshFeedbackEntry,
} from "@ninide/dsh-core/state";

import type { AgentHostState } from "../mainAgent/core/stateShape";

export interface WireDshServicesDeps {
  context: Context;
  state: AgentHostState;
  transitionDshGoal?: (
    goal: DshGoalRecord | undefined,
    ref: { id?: string; revision?: number } | undefined,
    phase: "active" | "paused" | "blocked" | "complete",
  ) => DshGoalRecord | undefined;
}

export type { DshGoalRecord, DshFeedbackEntry };

export function wireDshServices(deps: WireDshServicesDeps): void {
  const { context } = deps;

  context.provide("dshRemotes", {
    goalsCreate: async (agent: unknown, request: { objective?: string; maxGoalRounds?: number }) =>
      createGoal(agent, "current", request),
    goalsGet: async (agent: unknown) => getGoal(agent, "current"),
    goalsEdit: async (agent: unknown, ref: { id?: string; revision?: number }, patch: { objective?: string }) =>
      editGoal(agent, "current", ref, patch),
    goalsPause: async (agent: unknown, ref: { id?: string; revision?: number }) =>
      transitionGoal(agent, "current", ref, "paused"),
    goalsResume: async (agent: unknown, ref: { id?: string; revision?: number }) =>
      transitionGoal(agent, "current", ref, "active"),
    goalsComplete: async (agent: unknown, ref: { id?: string; revision?: number }) =>
      transitionGoal(agent, "current", ref, "complete"),
    goalsBlocked: async (agent: unknown, ref: { id?: string; revision?: number }, reason: string) =>
      blockGoal(agent, "current", ref, reason),
    goalsClear: async (agent: unknown, ref: { id?: string; revision?: number }) =>
      clearGoal(agent, "current", ref),
    messageFeedbackList: async (request: { sessionId?: string }) =>
      listFeedbackEntries(request, "current"),
    messageFeedbackPut: async (request: {
      sessionId?: string;
      messageId: string;
      rating: string;
      note?: string;
      ifVersion?: number | null;
    }) => putFeedbackEntry(request, "current"),
    messageFeedbackDelete: async (request: { sessionId?: string; messageId: string; ifVersion?: number | null }) =>
      deleteFeedbackEntry(request, "current"),
  });
}
