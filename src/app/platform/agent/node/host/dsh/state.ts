/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface DshGoalRecord {
  id: string;
  revision: number;
  objective: string;
  phase: "active" | "paused" | "blocked" | "complete";
  roundsStarted: number;
  maxGoalRounds: number;
  activation: "armed" | "disarmed";
  blockedReason?: { code: string; message: string };
}

export interface DshFeedbackEntry {
  rating: string;
  note?: string;
  version: number;
}

export const dshGoalState = new Map<string, DshGoalRecord>();

export const dshFeedbackState = new Map<string, Map<string, DshFeedbackEntry>>();

export function sessionKey(value: unknown, fallback: string): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") {
    const v = value as { id?: unknown; sessionId?: unknown };
    if (typeof v.id === "string") return v.id;
    if (typeof v.sessionId === "string") return v.sessionId;
  }
  return fallback;
}

export function getGoal(carrier: unknown, fallback: string): DshGoalRecord | undefined {
  const goal = dshGoalState.get(sessionKey(carrier, fallback));
  return goal ? { ...goal } : undefined;
}

export function createGoal(
  carrier: unknown,
  fallback: string,
  request: { objective?: string; maxGoalRounds?: number } = {},
): { ref: { id: string; revision: number } } {
  const key = sessionKey(carrier, fallback);
  const current = dshGoalState.get(key);
  if (current && current.phase !== "complete") throw new Error("goal already exists");
  const objective = String(request.objective ?? "").trim();
  if (!objective) throw new Error("goal objective must be non-empty");
  const maxGoalRounds =
    Number.isSafeInteger(request.maxGoalRounds) && (request.maxGoalRounds ?? 0) > 0
      ? (request.maxGoalRounds as number)
      : 3;
  const goal: DshGoalRecord = {
    id: `goal-${Date.now()}`,
    revision: 1,
    objective,
    phase: "active",
    roundsStarted: 0,
    maxGoalRounds,
    activation: "armed",
  };
  dshGoalState.set(key, goal);
  return { ref: { id: goal.id, revision: goal.revision } };
}

export function editGoal(
  carrier: unknown,
  fallback: string,
  ref: { id?: string; revision?: number } | undefined,
  patch: { objective?: string } = {},
): DshGoalRecord {
  const key = sessionKey(carrier, fallback);
  const goal = dshGoalState.get(key);
  if (!goal || goal.id !== ref?.id || goal.revision !== ref?.revision) {
    throw new Error("goal revision conflict");
  }
  if (patch.objective !== undefined) {
    const objective = patch.objective.trim();
    if (!objective) throw new Error("goal objective must be non-empty");
    goal.objective = objective;
  }
  goal.revision += 1;
  return { ...goal };
}

export function transitionGoal(
  carrier: unknown,
  fallback: string,
  ref: { id?: string; revision?: number } | undefined,
  phase: DshGoalRecord["phase"],
): DshGoalRecord {
  const key = sessionKey(carrier, fallback);
  const goal = dshGoalState.get(key);
  if (!goal || goal.id !== ref?.id || goal.revision !== ref?.revision) {
    throw new Error("goal revision conflict");
  }
  goal.revision += 1;
  goal.phase = phase;
  goal.activation = phase === "active" ? "armed" : "disarmed";
  if (phase !== "blocked") delete goal.blockedReason;
  return { ...goal };
}

export function blockGoal(
  carrier: unknown,
  fallback: string,
  ref: { id?: string; revision?: number } | undefined,
  reason: string,
): DshGoalRecord {
  const key = sessionKey(carrier, fallback);
  const goal = dshGoalState.get(key);
  if (!goal || goal.id !== ref?.id || goal.revision !== ref?.revision) {
    throw new Error("goal revision conflict");
  }
  const next: DshGoalRecord = transitionGoal(carrier, fallback, ref, "blocked");

  goal.blockedReason = { code: "MODEL_REPORTED_BLOCKED", message: String(reason).trim() };
  return next;
}

export function clearGoal(
  carrier: unknown,
  fallback: string,
  ref: { id?: string; revision?: number } | undefined,
): { id: string; revision: number } {
  const key = sessionKey(carrier, fallback);
  const goal = dshGoalState.get(key);
  if (!goal || goal.id !== ref?.id || goal.revision !== ref?.revision) {
    throw new Error("goal revision conflict");
  }
  dshGoalState.delete(key);
  return { id: goal.id, revision: goal.revision + 1 };
}

export function advanceGoalRounds(
  carrier: unknown,
  fallback: string,
  ref: { id?: string; revision?: number } | undefined,
): DshGoalRecord {
  const key = sessionKey(carrier, fallback);
  const goal = dshGoalState.get(key);
  if (!goal || goal.id !== ref?.id || goal.revision !== ref?.revision) {
    throw new Error("goal revision conflict");
  }
  if (goal.phase === "complete") {
    throw new Error("cannot advance rounds on a complete goal");
  }
  goal.roundsStarted += 1;
  goal.revision += 1;
  return { ...goal };
}

export function bumpGoalRevision(
  carrier: unknown,
  fallback: string,
  ref: { id?: string; revision?: number } | undefined,
): DshGoalRecord {
  const key = sessionKey(carrier, fallback);
  const goal = dshGoalState.get(key);
  if (!goal || goal.id !== ref?.id || goal.revision !== ref?.revision) {
    throw new Error("goal revision conflict");
  }
  goal.revision += 1;
  return { ...goal };
}

export function entriesFor(carrier: unknown, fallback: string): Map<string, DshFeedbackEntry> {
  const key = sessionKey(carrier, fallback);
  const entries = dshFeedbackState.get(key) ?? new Map<string, DshFeedbackEntry>();
  dshFeedbackState.set(key, entries);
  return entries;
}

export function listFeedbackEntries(
  request: { sessionId?: string } = {},
  fallback: string,
): Array<{ messageId: string } & DshFeedbackEntry> {
  const target = request.sessionId ?? fallback;
  const entries = dshFeedbackState.get(target) ?? new Map<string, DshFeedbackEntry>();
  return [...entries.entries()].map(([messageId, value]) => ({ messageId, ...value }));
}

export function putFeedbackEntry(
  request: {
    sessionId?: string;
    messageId: string;
    rating: string;
    note?: string;
    ifVersion?: number | null;
  },
  fallback: string,
): { messageId: string } & DshFeedbackEntry {
  const target = request.sessionId ?? fallback;
  const entries = entriesFor(target, target);
  const previous = entries.get(request.messageId);
  if ((request.ifVersion ?? null) !== (previous?.version ?? null)) {
    throw new Error("feedback version conflict");
  }
  const value: DshFeedbackEntry = {
    rating: request.rating,
    ...(request.note ? { note: request.note } : {}),
    version: (previous?.version ?? 0) + 1,
  };
  entries.set(request.messageId, value);
  return { ...value, messageId: request.messageId };
}

export function bulkPutFeedbackEntries(
  entries: Array<{
    messageId: string;
    rating: string;
    note?: string;
    ifVersion?: number | null;
  }>,
  sessionId: string,
): Array<{ messageId: string } & DshFeedbackEntry> {

  const targets = entries.map((entry) => {
    const map = entriesFor(sessionId, sessionId);
    const previous = map.get(entry.messageId);
    const previousVersion = previous?.version ?? null;
    if ((entry.ifVersion ?? null) !== previousVersion) {
      throw new Error(
        `feedback batch entry ${entry.messageId} version conflict (expected ${entry.ifVersion ?? "null"}, found ${previousVersion})`,
      );
    }
    return { entry, map, previousVersion };
  });

  return targets.map(({ entry, map, previousVersion }) => {
    const previous = map.get(entry.messageId);
    const value: DshFeedbackEntry = {
      rating: entry.rating,
      ...(entry.note ? { note: entry.note } : {}),
      version: (previous?.version ?? previousVersion ?? 0) + 1,
    };
    map.set(entry.messageId, value);
    return { ...value, messageId: entry.messageId };
  });
}

export function deleteFeedbackEntry(
  request: { sessionId?: string; messageId: string; ifVersion?: number | null },
  fallback: string,
): { absent: boolean } {
  const target = request.sessionId ?? fallback;
  const entries = entriesFor(target, target);
  const previous = entries.get(request.messageId);
  if (!previous) return { absent: true };
  if (request.ifVersion !== previous.version) throw new Error("feedback version conflict");
  entries.delete(request.messageId);
  return { absent: false };
}

export function __resetDshCoreStateForTests(): void {
  dshGoalState.clear();
  dshFeedbackState.clear();
}

export function listAllGoals(
  filter?: { phase?: DshGoalRecord["phase"] },
): Array<{ sessionId: string; goal: DshGoalRecord }> {
  const out: Array<{ sessionId: string; goal: DshGoalRecord }> = [];
  for (const [sessionId, goal] of dshGoalState) {
    if (filter?.phase && goal.phase !== filter.phase) continue;
    out.push({ sessionId, goal: { ...goal } });
  }
  return out;
}

export function feedbackSessionCount(): number {
  return dshFeedbackState.size;
}

export function feedbackEntryCount(): number {
  let total = 0;
  for (const entries of dshFeedbackState.values()) total += entries.size;
  return total;
}

export function searchGoalsByObjective(
  query: string,
  filter?: { phase?: DshGoalRecord["phase"] },
): Array<{ sessionId: string; goal: DshGoalRecord }> {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const out: Array<{ sessionId: string; goal: DshGoalRecord }> = [];
  for (const [sessionId, goal] of dshGoalState) {
    if (filter?.phase && goal.phase !== filter.phase) continue;
    if (goal.objective.toLowerCase().includes(needle)) {
      out.push({ sessionId, goal: { ...goal } });
    }
  }
  return out;
}

export function searchFeedbackEntries(
  query: string,
  options?: { sessionId?: string },
): Array<{ sessionId: string; messageId: string } & DshFeedbackEntry> {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const out: Array<{ sessionId: string; messageId: string } & DshFeedbackEntry> = [];
  for (const [sessionId, entries] of dshFeedbackState) {
    if (options?.sessionId && sessionId !== options.sessionId) continue;
    for (const [messageId, entry] of entries) {
      const haystack = `${entry.rating}\n${entry.note ?? ""}`.toLowerCase();
      if (haystack.includes(needle)) {
        out.push({ sessionId, messageId, ...entry });
      }
    }
  }
  return out;
}

export function sessionSummary(
  carrier: unknown,
  fallback: string,
): {
  sessionId: string;
  goal: DshGoalRecord | undefined;
  feedbackEntries: Array<{ messageId: string } & DshFeedbackEntry>;
} {
  const key = sessionKey(carrier, fallback);
  const goal = dshGoalState.get(key);
  const entries = dshFeedbackState.get(key) ?? new Map<string, DshFeedbackEntry>();
  return {
    sessionId: key,
    goal: goal ? { ...goal } : undefined,
    feedbackEntries: [...entries.entries()].map(([messageId, value]) => ({ messageId, ...value })),
  };
}

export function aggregateGoalStats(): {
  total: number;
  byPhase: Record<DshGoalRecord["phase"], number>;
  totalRoundsStarted: number;
  averageRoundsStarted: number;
  totalMaxRounds: number;
} {
  let total = 0;
  let totalRoundsStarted = 0;
  let totalMaxRounds = 0;
  const byPhase: Record<DshGoalRecord["phase"], number> = {
    active: 0,
    paused: 0,
    blocked: 0,
    complete: 0,
  };
  for (const goal of dshGoalState.values()) {
    total += 1;
    byPhase[goal.phase] += 1;
    totalRoundsStarted += goal.roundsStarted;
    totalMaxRounds += goal.maxGoalRounds;
  }
  return {
    total,
    byPhase,
    totalRoundsStarted,
    averageRoundsStarted: total > 0 ? totalRoundsStarted / total : 0,
    totalMaxRounds,
  };
}

export function sessionAggregateStats(): {
  goals: ReturnType<typeof aggregateGoalStats>;
  feedback: { sessionCount: number; entryCount: number };
} {
  return {
    goals: aggregateGoalStats(),
    feedback: {
      sessionCount: feedbackSessionCount(),
      entryCount: feedbackEntryCount(),
    },
  };
}

export function purgeSession(carrier: unknown, fallback: string): {
  goalsCleared: number;
  feedbackEntriesCleared: number;
} {
  const key = sessionKey(carrier, fallback);
  let goalsCleared = 0;
  let feedbackEntriesCleared = 0;

  if (dshGoalState.delete(key)) goalsCleared = 1;

  const entries = dshFeedbackState.get(key);
  if (entries) {
    feedbackEntriesCleared = entries.size;
    dshFeedbackState.delete(key);
  }

  return { goalsCleared, feedbackEntriesCleared };
}

/**
 * Registers a Pi extension slash/RPC command using Pi's canonical two-argument
 * `registerCommand(name, options)` contract cleanly without duplicate casts.
 */
export function registerDshCommand(
  api: unknown,
  name: string,
  description: string,
  handler: (args: unknown) => Promise<unknown> | unknown,
): void {
  const reg = (api as { registerCommand?: unknown } | undefined)?.registerCommand;
  if (typeof reg !== "function") return;
  const wrappedHandler = async (args: unknown): Promise<unknown> => {
    if (typeof args === "string") {
      const trimmed = args.trim();
      if (trimmed.startsWith("{")) {
        try {
          return await handler(JSON.parse(trimmed));
        } catch {
          // pass through raw string when not valid JSON
        }
      }
    }
    return handler(args);
  };
  (reg as (cmdName: string, opts: { description: string; handler: (args: unknown) => Promise<unknown> }) => void).call(
    api,
    name,
    { description, handler: wrappedHandler },
  );
}
