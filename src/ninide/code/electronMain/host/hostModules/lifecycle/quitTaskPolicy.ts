/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface HarnessTaskSnapshot {
  id: string;
  kind: string;
  description: string;
  status: "running" | "stopping" | "completed" | "killed" | "failed";
  sessionId?: string;
}

const ACTIVE_TASK_STATUSES = new Set<string>(["running", "stopping"]);

export type QuitPolicyDecision =
   
  | { kind: "proceed" }
   
  | { kind: "ask_user"; activeTasks: ActiveTask[] };

export interface ActiveTask {
  id: string;
  kind: string;
  description: string;
  sessionId?: string;
  status: "running" | "stopping";
}

/**
 * Classify a task snapshot for quit-decision purposes.
 *
 * @param tasks  Snapshot from `listRunningTasks()`.
 *                Tasks with done-statuses (completed/killed/failed) are
 *                filtered out — they no longer hold resources.
 * @returns QuitPolicyDecision — either "proceed" or "ask_user".
 *
 * Design rationale:
 *   - "stopping" tasks are included as active because they still hold
 *     a harness fiber until abort completes. Quitting while a task is
 *     stopping would leak that fiber.
 *   - Done tasks are never blocking — they are excluded from the active list.
 *   - The caller (quit-gate.ts) converts this into a native dialog with
 *     a bounded timeout fallback.
 */
export function classifyQuitTasks(
  tasks: ReadonlyArray<HarnessTaskSnapshot>,
): QuitPolicyDecision {
  const active = tasks.filter(
    (t): t is HarnessTaskSnapshot & { status: "running" | "stopping" } =>
      ACTIVE_TASK_STATUSES.has(t.status),
  );

  if (active.length === 0) {
    return { kind: "proceed" };
  }

  return {
    kind: "ask_user",
    activeTasks: active.map((t) => ({
      id: t.id,
      kind: t.kind,
      description: t.description,
      sessionId: t.sessionId,
      status: t.status,
    })),
  };
}

/**
 * Format active tasks for a quit-confirmation dialog body.
 * Used by the quit gate to build the native dialog message.
 *
 * @param activeTasks  From classifyQuitTasks() result.activeTasks.
 * @param maxItems     Maximum tasks to list before truncating (default 5).
 * @returns A human-readable string suitable for a dialog message body.
 */
export function formatQuitDialogBody(
  activeTasks: ActiveTask[],
  maxItems = 5,
): string {
  if (activeTasks.length === 0) return "No running tasks.";

  const items = activeTasks.slice(0, maxItems);
  const lines = items.map(
    (t) =>
      `• ${t.description || t.id} (${
        t.status === "running" ? "running" : "stopping"
      })`,
  );

  if (activeTasks.length > maxItems) {
    lines.push(`...and ${activeTasks.length - maxItems} more task(s)`);
  }

  return (
    `${activeTasks.length} task(s) are still running:\n` +
    lines.join("\n") +
    "\n\nChoose an action:"
  );
}

export const QUIT_DECISION_OPTIONS = {
   
  CANCEL: "cancel" as const,
   
  FORCE: "force" as const,
   
  BACKGROUND: "background" as const,
} as const;

export type QuitDecision =
  (typeof QUIT_DECISION_OPTIONS)[keyof typeof QUIT_DECISION_OPTIONS];

export function isBlockingDecision(decision: QuitDecision): boolean {
  return decision === QUIT_DECISION_OPTIONS.CANCEL;
}

export function shouldAbortTasksOnQuit(decision: QuitDecision): boolean {
  return decision === QUIT_DECISION_OPTIONS.FORCE;
}

export function isBackgroundQuit(decision: QuitDecision): boolean {
  return decision === QUIT_DECISION_OPTIONS.BACKGROUND;
}
