/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Mastra (`packages/core/src/tools/builtin/task-tools.ts`):
 *  Copyright (c) 2025 Kepler Software, Inc. — Licensed under the Apache License 2.0.
 *--------------------------------------------------------------------------------------------*/

import { TaskLedger, type PortableTaskItem, type StoragePort } from "@app/agent";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { ThreadStateStore } from "@app/storage";
import type { BrainTaskNode, BrainTaskStatus } from "../../../../../src/app/platform/agent/common/brainTypes";
import { registerGuardedTool } from "../../../tools/src/common/toolSafety";
import { syncBrainTaskMarkdown } from "./brainFiles";

export const TASK_GRAPH_SLOT_KEY = "taskGraph";

export interface TaskNodeInput {
  id?: string;
  content: string;
  status: BrainTaskStatus;
  activeForm: string;
  blockedBy?: string[];
  owner?: string;
  teamId?: string;
}

export interface TaskCheckSummary {
  total: number;
  completed: number;
  inProgress: number;
  pending: number;
  blocked: number;
  ready: number;
  incomplete: number;
  hasTasks: boolean;
  allCompleted: boolean;
}

export interface TaskMutationResult {
  content: string;
  tasks: BrainTaskNode[];
  isError: boolean;
}

const TASK_ID_SLUG_MAX_LENGTH = 48;

function slugifyTaskContent(content: string): string {
  let slug = "";
  let pendingSep = false;
  for (const ch of content.toLowerCase()) {
    const code = ch.charCodeAt(0);
    const isAlphaNum = (code >= 97 && code <= 122) || (code >= 48 && code <= 57);
    if (isAlphaNum) {
      if (pendingSep && slug.length > 0 && slug.length < TASK_ID_SLUG_MAX_LENGTH) {
        slug += "_";
      }
      if (slug.length >= TASK_ID_SLUG_MAX_LENGTH) break;
      slug += ch;
      pendingSep = false;
      continue;
    }
    pendingSep = slug.length > 0;
  }
  return slug;
}

function createDeterministicTaskId(task: TaskNodeInput, occurrence: number): string {
  const slug = slugifyTaskContent(task.content);
  const suffix = occurrence > 1 ? `_${occurrence}` : "";
  return `task_${slug || "item"}${suffix}`;
}

function makeUniqueTaskId(id: string, usedIds: Set<string>, reservedIds: Set<string>): string {
  if (!usedIds.has(id) && !reservedIds.has(id)) return id;
  let suffix = 2;
  let next = `${id}_${suffix}`;
  while (usedIds.has(next) || reservedIds.has(next)) {
    suffix += 1;
    next = `${id}_${suffix}`;
  }
  return next;
}

export function assignTaskIds(
  inputs: readonly TaskNodeInput[],
  previousTasks: readonly BrainTaskNode[] = [],
): BrainTaskNode[] {
  const usedIds = new Set<string>();
  const contentCounts = new Map<string, number>();
  const omittedContentCounts = new Map<string, number>();
  const explicitIds = new Set(inputs.map((t) => t.id).filter((id): id is string => Boolean(id?.trim())));
  const reusablePrevious = new Map<number, string>();

  for (const task of inputs) {
    if (!task.id?.trim()) {
      omittedContentCounts.set(task.content, (omittedContentCounts.get(task.content) ?? 0) + 1);
    }
  }

  inputs.forEach((task, index) => {
    if (task.id?.trim() || omittedContentCounts.get(task.content) !== 1) return;
    const matches = previousTasks.filter((p) => p.content === task.content && !explicitIds.has(p.id));
    if (matches.length === 1) {
      reusablePrevious.set(index, matches[0]!.id);
    }
  });

  const reservedIds = new Set([...explicitIds, ...reusablePrevious.values()]);

  return inputs.map((task, index) => {
    const occ = (contentCounts.get(task.content) ?? 0) + 1;
    contentCounts.set(task.content, occ);
    const trimmedExplicit = task.id?.trim();
    const requestedId = trimmedExplicit && !usedIds.has(trimmedExplicit) ? trimmedExplicit : undefined;
    const reusableId = reusablePrevious.get(index);
    const id =
      requestedId ??
      (reusableId && !usedIds.has(reusableId)
        ? reusableId
        : makeUniqueTaskId(createDeterministicTaskId(task, occ), usedIds, reservedIds));
    usedIds.add(id);

    return {
      id,
      content: task.content.trim(),
      activeForm: task.activeForm.trim(),
      status: task.status,
      blockedBy: Array.isArray(task.blockedBy)
        ? [...new Set(task.blockedBy.map((d) => String(d).trim()).filter(Boolean))]
        : [],
      ...(task.owner?.trim() ? { owner: task.owner.trim() } : {}),
      ...(task.teamId?.trim() ? { teamId: task.teamId.trim() } : {}),
    };
  });
}

export function validateTaskDag(tasks: readonly BrainTaskNode[]): string | null {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  for (const task of tasks) {
    for (const dep of task.blockedBy) {
      if (dep === task.id) return `Task '${task.id}' cannot depend on itself.`;
      if (!byId.has(dep)) return `Task '${task.id}' depends on unknown task ID '${dep}'.`;
    }
  }

  const visitState = new Map<string, "visiting" | "visited">();
  const hasCycle = (id: string): string | null => {
    const state = visitState.get(id);
    if (state === "visiting") return id;
    if (state === "visited") return null;
    visitState.set(id, "visiting");
    const node = byId.get(id)!;
    for (const dep of node.blockedBy) {
      const cyc = hasCycle(dep);
      if (cyc) return cyc;
    }
    visitState.set(id, "visited");
    return null;
  };

  for (const task of tasks) {
    const cycleId = hasCycle(task.id);
    if (cycleId) {
      return `Dependency cycle detected involving task '${cycleId}'.`;
    }
  }
  return null;
}

function blockingDependencies(task: BrainTaskNode, tasks: readonly BrainTaskNode[]): BrainTaskNode[] {
  if (task.blockedBy.length === 0) return [];
  const byId = new Map(tasks.map((t) => [t.id, t]));
  return task.blockedBy
    .map((depId) => byId.get(depId))
    .filter((dep): dep is BrainTaskNode => Boolean(dep && dep.status !== "completed"));
}

export function summarizeTaskGraph(tasks: readonly BrainTaskNode[]): {
  summary: TaskCheckSummary;
  readyTasks: BrainTaskNode[];
  blockedTasks: BrainTaskNode[];
  incompleteTasks: BrainTaskNode[];
} {
  const completedTasks = tasks.filter((t) => t.status === "completed");
  const inProgressTasks = tasks.filter((t) => t.status === "in_progress");
  const pendingTasks = tasks.filter((t) => t.status === "pending");
  const incompleteTasks = [...inProgressTasks, ...pendingTasks];
  const readyTasks = pendingTasks.filter((t) => blockingDependencies(t, tasks).length === 0);
  const blockedTasks = pendingTasks.filter((t) => blockingDependencies(t, tasks).length > 0);

  return {
    summary: {
      total: tasks.length,
      completed: completedTasks.length,
      inProgress: inProgressTasks.length,
      pending: pendingTasks.length,
      blocked: blockedTasks.length,
      ready: readyTasks.length,
      incomplete: incompleteTasks.length,
      hasTasks: tasks.length > 0,
      allCompleted: tasks.length > 0 && incompleteTasks.length === 0,
    },
    readyTasks,
    blockedTasks,
    incompleteTasks,
  };
}

function demoteExtraInProgress(tasks: readonly BrainTaskNode[], keepIndex: number): BrainTaskNode[] {
  return tasks.map((t, idx) =>
    t.status === "in_progress" && idx !== keepIndex ? { ...t, status: "pending" as const } : t,
  );
}

function formatTaskListSummary(tasks: readonly BrainTaskNode[]): string {
  const completed = tasks.filter((t) => t.status === "completed").length;
  const inProgress = tasks.find((t) => t.status === "in_progress");
  let out = `Tasks updated: [${completed}/${tasks.length} completed]`;
  if (inProgress) {
    out += `\nCurrently: ${inProgress.activeForm} (${inProgress.id})`;
  }
  if (tasks.length > 0) {
    out += `\nTask IDs:\n${tasks
      .map((t) => `- ${t.id}: ${t.content} (${t.status}${t.blockedBy.length ? `, blockedBy=[${t.blockedBy.join(",")}]` : ""})`)
      .join("\n")}`;
  }
  return out;
}

function toPortableTaskItem(node: BrainTaskNode, now: number): PortableTaskItem {
  return {
    id: node.id,
    subject: node.content,
    ...(node.activeForm && node.activeForm !== node.content ? { description: node.activeForm } : {}),
    status: node.status,
    ...(node.blockedBy.length > 0 ? { dependsOn: [...node.blockedBy] } : {}),
    ...(node.owner ? { owner: node.owner } : {}),
    ...(node.teamId ? { teamId: node.teamId } : {}),
    updatedAt: now,
  };
}

function fromPortableTaskItem(item: PortableTaskItem): BrainTaskNode {
  return {
    id: item.id,
    content: item.subject,
    activeForm: item.description?.trim() || item.subject,
    status: item.status === "blocked" ? "pending" : item.status,
    blockedBy: Array.isArray(item.dependsOn) ? [...item.dependsOn] : [],
    ...(item.owner ? { owner: item.owner } : {}),
    ...(item.teamId ? { teamId: item.teamId } : {}),
  };
}

class ThreadStateLedgerStorage implements StoragePort {
  constructor(private readonly threadStore: ThreadStateStore) {}

  async load<T = unknown>(_scope: string, key: string): Promise<T | undefined> {
    const entry = this.threadStore.getState<BrainTaskNode[]>(key, TASK_GRAPH_SLOT_KEY);
    if (!Array.isArray(entry?.value)) return undefined;
    const now = Date.now();
    return entry.value.map((node) => toPortableTaskItem(node, now)) as unknown as T;
  }

  async save<T = unknown>(_scope: string, key: string, value: T): Promise<void> {
    const items = Array.isArray(value) ? (value as PortableTaskItem[]) : [];
    const nodes = items.map(fromPortableTaskItem);
    await this.threadStore.setState(key, TASK_GRAPH_SLOT_KEY, nodes);
  }

  async delete(_scope: string, key: string): Promise<void> {
    await this.threadStore.setState(key, TASK_GRAPH_SLOT_KEY, []);
  }
}

export class TaskGraphStore {
  private readonly queues = new Map<string, Promise<unknown>>();
  private readonly inTurnCache = new Map<string, BrainTaskNode[]>();
  private readonly ledger: TaskLedger;

  constructor(private readonly threadStore: ThreadStateStore) {
    this.ledger = new TaskLedger(new ThreadStateLedgerStorage(threadStore));
  }

  getTasks(threadId: string): BrainTaskNode[] {
    const cached = this.inTurnCache.get(threadId);
    if (cached) return cached;
    const entry = this.threadStore.getState<BrainTaskNode[]>(threadId, TASK_GRAPH_SLOT_KEY);
    return Array.isArray(entry?.value) ? entry.value : [];
  }

  private async runSerialized<T>(threadId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.queues.get(threadId) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    const tail = next.then(
      () => undefined,
      () => undefined,
    );
    this.queues.set(threadId, tail);
    try {
      return await next;
    } finally {
      if (this.queues.get(threadId) === tail) {
        this.queues.delete(threadId);
      }
    }
  }

  async writeTasks(threadId: string, inputs: readonly TaskNodeInput[]): Promise<TaskMutationResult> {
    return this.runSerialized(threadId, async () => {
      const current = this.getTasks(threadId);
      const normalized = assignTaskIds(inputs, current);
      if (normalized.filter((t) => t.status === "in_progress").length > 1) {
        return { content: "Only one task can be in_progress at a time.", tasks: current, isError: true };
      }
      const dagErr = validateTaskDag(normalized);
      if (dagErr) {
        return { content: dagErr, tasks: current, isError: true };
      }
      for (const task of normalized) {
        if (task.status !== "pending") {
          const blockers = blockingDependencies(task, normalized);
          if (blockers.length > 0) {
            return {
              content: `Task '${task.id}' is blocked by incomplete task(s): ${blockers.map((b) => b.id).join(", ")}.`,
              tasks: current,
              isError: true,
            };
          }
        }
      }
      await this.persistGraph(threadId, normalized);
      return { content: formatTaskListSummary(normalized), tasks: normalized, isError: false };
    });
  }

  async updateTask(
    threadId: string,
    patch: { id: string; content?: string; status?: BrainTaskStatus; activeForm?: string; blockedBy?: string[]; owner?: string; teamId?: string },
  ): Promise<TaskMutationResult> {
    return this.runSerialized(threadId, async () => {
      const current = this.getTasks(threadId);
      const idx = current.findIndex((t) => t.id === patch.id);
      if (idx === -1) {
        return { content: `Task not found: ${patch.id}`, tasks: current, isError: true };
      }

      const candidate = current.map((t, i) =>
        i === idx
          ? {
              ...t,
              ...(patch.content !== undefined ? { content: patch.content.trim() } : {}),
              ...(patch.status !== undefined ? { status: patch.status } : {}),
              ...(patch.activeForm !== undefined ? { activeForm: patch.activeForm.trim() } : {}),
              ...(patch.blockedBy !== undefined ? { blockedBy: [...new Set(patch.blockedBy.filter(Boolean))] } : {}),
              ...(patch.owner !== undefined ? (patch.owner.trim() ? { owner: patch.owner.trim() } : {}) : {}),
              ...(patch.teamId !== undefined ? (patch.teamId.trim() ? { teamId: patch.teamId.trim() } : {}) : {}),
            }
          : t,
      );

      const dagErr = validateTaskDag(candidate);
      if (dagErr) {
        return { content: dagErr, tasks: current, isError: true };
      }

      const target = candidate[idx]!;
      if (target.status !== "pending") {
        const blockers = blockingDependencies(target, candidate);
        if (blockers.length > 0) {
          return {
            content: `Cannot transition '${target.id}' to ${target.status}; blocked by incomplete task(s): ${blockers.map((b) => b.id).join(", ")}.`,
            tasks: current,
            isError: true,
          };
        }
      }

      const updated = target.status === "in_progress" ? demoteExtraInProgress(candidate, idx) : candidate;
      await this.persistGraph(threadId, updated);
      return { content: formatTaskListSummary(updated), tasks: updated, isError: false };
    });
  }

  async completeTask(threadId: string, id: string): Promise<TaskMutationResult> {
    return this.updateTask(threadId, { id, status: "completed" });
  }

  /**
   * Claim an unowned, unblocked team task for `owner`. Teammates self-claim only
   * tasks that are still pending and have no incomplete dependencies.
   */
  async claimTask(threadId: string, id: string, owner: string, teamId?: string): Promise<TaskMutationResult> {
    return this.runSerialized(threadId, async () => {
      const current = this.getTasks(threadId);
      const target = current.find((t) => t.id === id);
      if (!target) return { content: `Task not found: ${id}`, tasks: current, isError: true };
      if (target.owner && target.owner !== owner) {
        return { content: `Task '${id}' is already owned by '${target.owner}'.`, tasks: current, isError: true };
      }
      if (target.status !== "pending") {
        return { content: `Task '${id}' cannot be claimed because its status is ${target.status}.`, tasks: current, isError: true };
      }
      const blockers = blockingDependencies(target, current);
      if (blockers.length > 0) {
        return { content: `Task '${id}' is blocked by incomplete task(s): ${blockers.map((b) => b.id).join(", ")}.`, tasks: current, isError: true };
      }
      const candidate = current.map((t) =>
        t.id === id
          ? { ...t, owner, ...(teamId ? { teamId } : {}), status: "in_progress" as const }
          : t,
      );
      const updated = demoteExtraInProgress(candidate, candidate.findIndex((t) => t.id === id));
      await this.persistGraph(threadId, updated);
      return { content: `Task '${id}' claimed by '${owner}'.`, tasks: updated, isError: false };
    });
  }

  private async persistGraph(threadId: string, nodes: BrainTaskNode[]): Promise<void> {
    const now = Date.now();
    await this.ledger.manage(
      {
        sessionId: threadId,
        action: nodes.length === 0 ? "clear" : "set",
        items: nodes.map((n) => ({
          id: n.id,
          subject: n.content,
          ...(n.activeForm && n.activeForm !== n.content ? { description: n.activeForm } : {}),
          status: n.status,
          ...(n.blockedBy.length > 0 ? { dependsOn: [...n.blockedBy] } : {}),
          ...(n.owner ? { owner: n.owner } : {}),
          ...(n.teamId ? { teamId: n.teamId } : {}),
        })),
      },
      now,
    );
    this.inTurnCache.set(threadId, nodes);
    syncBrainTaskMarkdown(threadId, nodes);
  }

  checkTasks(threadId: string): ReturnType<typeof summarizeTaskGraph> & { tasks: BrainTaskNode[] } {
    const tasks = this.getTasks(threadId);
    return { tasks, ...summarizeTaskGraph(tasks) };
  }
}

function resolveThreadId(ctx: unknown): string {
  const rec = ctx as { sessionManager?: { getSessionId?: () => string }; sessionId?: string } | undefined;
  return rec?.sessionManager?.getSessionId?.() ?? rec?.sessionId ?? "default";
}

export function registerTaskGraphTools(pi: ExtensionAPI, taskStore: TaskGraphStore): void {
  registerGuardedTool(pi, {
    name: "taskManage",
    label: "Manage Task Ledger",
    description:
      "Manage the structured thread task ledger (write/replace list, update node, complete node, check status, or clear). Use only for multi-step implementation work.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["write", "update", "complete", "check", "clear"],
          description: "Task ledger operation (default 'check' if omitted)",
        },
        tasks: {
          type: "array",
          description: "Complete ordered task list for action='write'",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              content: { type: "string" },
              activeForm: { type: "string" },
              status: { type: "string", enum: ["pending", "in_progress", "completed"] },
              blockedBy: { type: "array", items: { type: "string" } },
            },
            required: ["content", "status"],
          },
        },
        id: { type: "string", description: "Target task ID for action='update' or 'complete'" },
        content: { type: "string" },
        activeForm: { type: "string" },
        status: { type: "string", enum: ["pending", "in_progress", "completed"] },
        blockedBy: { type: "array", items: { type: "string" } },
      },
      required: ["action"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const tid = resolveThreadId(ctx);
      const action = String(params.action ?? "check");

      if (action === "write") {
        const rawList = Array.isArray(params.tasks) ? (params.tasks as Array<Record<string, unknown>>) : [];
        const inputs: TaskNodeInput[] = rawList.map((raw) => {
          const content = String(raw.content ?? raw.title ?? "");
          return {
            ...(typeof raw.id === "string" ? { id: raw.id } : {}),
            content,
            activeForm: typeof raw.activeForm === "string" && raw.activeForm.trim() ? raw.activeForm : content,
                          status: (raw.status === "inProgress"
                ? "in_progress"
                : raw.status === "done"
                  ? "completed"
                  : raw.status === "todo"
                    ? "pending"
                    : raw.status ?? "pending") as BrainTaskStatus,
              ...(Array.isArray(raw.blockedBy) ? { blockedBy: raw.blockedBy.map(String) } : {}),
              ...(typeof raw.owner === "string" ? { owner: raw.owner } : {}),
              ...(typeof raw.teamId === "string" ? { teamId: raw.teamId } : {}),
            };
        });
        const res = await taskStore.writeTasks(tid, inputs);
        return {
          content: [{ type: "text", text: res.content }],
          details: { ok: !res.isError, tasks: res.tasks, isError: res.isError },
        };
      }

      if (action === "update") {
        const res = await taskStore.updateTask(tid, {
          id: String(params.id ?? ""),
          ...(typeof params.content === "string" ? { content: params.content } : {}),
          ...(typeof params.activeForm === "string" ? { activeForm: params.activeForm } : {}),
          ...(typeof params.status === "string" ? { status: params.status as BrainTaskStatus } : {}),
          ...(Array.isArray(params.blockedBy) ? { blockedBy: params.blockedBy.map(String) } : {}),
        });
        return {
          content: [{ type: "text", text: res.content }],
          details: { ok: !res.isError, tasks: res.tasks, isError: res.isError },
        };
      }

      if (action === "complete") {
        const res = await taskStore.completeTask(tid, String(params.id ?? ""));
        return {
          content: [{ type: "text", text: res.content }],
          details: { ok: !res.isError, tasks: res.tasks, isError: res.isError },
        };
      }

      if (action === "clear") {
        const res = await taskStore.writeTasks(tid, []);
        return {
          content: [{ type: "text", text: "Task ledger cleared." }],
          details: { ok: true, tasks: res.tasks, isError: false },
        };
      }

      const status = taskStore.checkTasks(tid);
      const { summary, readyTasks, blockedTasks, incompleteTasks, tasks } = status;
      const lines = !summary.hasTasks
        ? ["No tasks tracked yet. Use taskManage(action='write') only when coordinating complex multi-step edits."]
        : [
            `Task Status: [${summary.completed}/${summary.total} completed, ${summary.ready} ready, ${summary.blocked} blocked]`,
            `All completed: ${summary.allCompleted ? "YES" : "NO"}`,
            ...(readyTasks.length ? [`Ready: ${readyTasks.map((t) => t.id).join(", ")}`] : []),
            ...(blockedTasks.length ? [`Blocked: ${blockedTasks.map((t) => `${t.id}<-${t.blockedBy.join("+")}`).join(", ")}`] : []),
          ];
      return {
        content: [{ type: "text", text: lines.join("\n") }],
        details: { ok: true, summary, tasks, readyTasks, blockedTasks, incompleteTasks },
      };
    },
  });
}
