/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface TruncationBudget {
   
  maxChars: number;
   
  keepFirst: number;
   
  keepLast: number;
}

export interface TruncationEvent {
  sessionId: string;
   
  dropped: number;
   
  totalChars: number;
   
  budget: TruncationBudget;
}

export interface TruncationSummary {
  events: number;
   
  dropped: number;
   
  totalChars: number;
   
  affectedSessions: number;
}

function isTruncationBudget(value: unknown): value is TruncationBudget {
  if (!value || typeof value !== "object") return false;
  const budget = value as Record<string, unknown>;
  return (
    typeof budget.maxChars === "number" && Number.isFinite(budget.maxChars) && budget.maxChars > 0 &&
    typeof budget.keepFirst === "number" && Number.isFinite(budget.keepFirst) && budget.keepFirst >= 0 &&
    typeof budget.keepLast === "number" && Number.isFinite(budget.keepLast) && budget.keepLast >= 0
  );
}

export function isTruncationEvent(value: unknown): value is TruncationEvent {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.sessionId === "string" && candidate.sessionId.length > 0 &&
    typeof candidate.dropped === "number" && Number.isFinite(candidate.dropped) &&
    typeof candidate.totalChars === "number" && Number.isFinite(candidate.totalChars) &&
    typeof candidate.budget === "object" && isTruncationBudget(candidate.budget)
  );
}

export function parseTruncationEvent(value: unknown): TruncationEvent | null {
  if (!isTruncationEvent(value)) return null;
  if (value.dropped < 0 || value.totalChars < 0) return null;
  return {
    sessionId: value.sessionId,
    dropped: Math.round(value.dropped),
    totalChars: Math.round(value.totalChars),
    budget: {
      maxChars: value.budget.maxChars,
      keepFirst: value.budget.keepFirst,
      keepLast: value.budget.keepLast,
    },
  };
}

export function summarizeTruncationEvents(
  events: readonly TruncationEvent[],
): TruncationSummary {
  const sessions = new Set<string>();
  let dropped = 0;
  let totalChars = 0;
  let validEvents = 0;
  for (const event of events) {
    if (!isTruncationEvent(event)) continue;
    sessions.add(event.sessionId);
    dropped += event.dropped;
    totalChars += event.totalChars;
    validEvents += 1;
  }
  return {
    events: validEvents,
    dropped,
    totalChars,
    affectedSessions: sessions.size,
  };
}
