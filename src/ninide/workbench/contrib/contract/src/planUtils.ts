/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Plan, PlanEntry, PlanEntryPriority, PlanEntryStatus } from "@ninide/shared-types";

export function reorderPlan(plan: Plan, from: number, to: number): Plan {
  const entries = [...plan.entries];
  if (from < 0 || from >= entries.length) return plan;
  const clampedTo = Math.max(0, Math.min(to, entries.length - 1));
  if (from === clampedTo) return plan;
  const [moved] = entries.splice(from, 1);
  entries.splice(clampedTo, 0, moved);
  return { ...plan, entries };
}

export function addPlanEntry(
  plan: Plan,
  content: string,
  priority: PlanEntryPriority = "medium",
): Plan {
  const text = content.trim();
  if (!text) return plan;
  const entry: PlanEntry = { content: text, priority, status: "pending" };
  return { ...plan, entries: [...plan.entries, entry] };
}

export function removePlanEntry(plan: Plan, index: number): Plan {
  if (index < 0 || index >= plan.entries.length) return plan;
  return { ...plan, entries: plan.entries.filter((_, i) => i !== index) };
}

export function setEntryStatus(plan: Plan, index: number, status: PlanEntryStatus): Plan {
  if (index < 0 || index >= plan.entries.length) return plan;
  return {
    ...plan,
    entries: plan.entries.map((e, i) => (i === index ? { ...e, status } : e)),
  };
}

export function setEntryPriority(plan: Plan, index: number, priority: PlanEntryPriority): Plan {
  if (index < 0 || index >= plan.entries.length) return plan;
  return {
    ...plan,
    entries: plan.entries.map((e, i) => (i === index ? { ...e, priority } : e)),
  };
}

export function setEntryContent(plan: Plan, index: number, content: string): Plan {
  const text = content.trim();
  if (!text || index < 0 || index >= plan.entries.length) return plan;
  return {
    ...plan,
    entries: plan.entries.map((e, i) => (i === index ? { ...e, content: text } : e)),
  };
}

export function cycleEntryStatus(plan: Plan, index: number): Plan {
  if (index < 0 || index >= plan.entries.length) return plan;
  const cur = plan.entries[index].status;
  const next: PlanEntryStatus =
    cur === "pending" ? "in_progress" : cur === "in_progress" ? "completed" : "pending";
  return setEntryStatus(plan, index, next);
}

export function planStats(plan: Plan): {
  total: number;
  completed: number;
  inProgress: number;
  pending: number;
  progressPct: number;
} {
  const total = plan.entries.length;
  const completed = plan.entries.filter((e) => e.status === "completed").length;
  const inProgress = plan.entries.filter((e) => e.status === "in_progress").length;
  const pending = plan.entries.filter((e) => e.status === "pending").length;
  const progressPct = total > 0 ? Math.round((completed / total) * 100) : 0;
  return { total, completed, inProgress, pending, progressPct };
}
