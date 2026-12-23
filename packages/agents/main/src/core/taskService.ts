/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { TaskCatalog, type TaskCatalogEntry } from "@app/storage";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

import { syncBrainTaskMarkdown } from "../../../brain/src/workflows/brainFiles";
import type { BrainTaskNode } from "../../../../../src/app/platform/agent/common/brainTypes";
import { piHome } from "./hostPaths";

export interface TaskServiceEntry {
  id: string;
  content: string;
  status: string;
  blockedBy?: string[];
  createdAt: string;
  updatedAt: string;
  order: number;
}

export class TaskService {
  private readonly blockedByBySession = new Map<string, Map<string, string[]>>();

  constructor(private readonly catalog: TaskCatalog) {}

  async list(sessionId: string): Promise<TaskServiceEntry[]> {
    const entries = await this.catalog.list(sessionId);
    const deps = this.blockedByBySession.get(sessionId);
    if (!deps || deps.size === 0) return entries;
    return entries.map((entry) => {
      const blockedBy = deps.get(entry.id);
      return blockedBy && blockedBy.length > 0 ? { ...entry, blockedBy } : entry;
    });
  }

  private syncTaskMarkdown(sessionId: string, entries: readonly TaskCatalogEntry[]): void {
    const deps = this.blockedByBySession.get(sessionId);
    const nodes: BrainTaskNode[] = entries.map((entry) => ({
      id: entry.id,
      content: entry.content,
      activeForm: entry.content,
      status:
        entry.status === "completed"
          ? "completed"
          : entry.status === "in_progress"
            ? "in_progress"
            : "pending",
      blockedBy: deps?.get(entry.id) ?? [],
    }));
    syncBrainTaskMarkdown(sessionId, nodes);
  }

  async add(sessionId: string, content: string): Promise<{ id: string }> {
    const now = new Date().toISOString();
    const id = `task-${randomUUID()}`;
    const existing = await this.catalog.list(sessionId);
    const entry: TaskCatalogEntry = {
      id,
      content,
      status: "pending",
      createdAt: now,
      updatedAt: now,
      order: existing.length,
    };
    const next = [...existing, entry];
    await this.catalog.replace(sessionId, next);
    this.syncTaskMarkdown(sessionId, next);
    return { id };
  }

  async update(
    sessionId: string,
    taskId: string,
    patch: { status?: string },
  ): Promise<{ id: string } | null> {
    const existing = await this.catalog.list(sessionId);
    const idx = existing.findIndex((entry) => entry.id === taskId);
    if (idx === -1) return null;
    const target = existing[idx]!;
    const updated: TaskCatalogEntry = {
      ...target,
      ...(patch.status ? { status: patch.status } : {}),
      updatedAt: new Date().toISOString(),
    };
    const next = [...existing];
    next[idx] = updated;
    await this.catalog.replace(sessionId, next);
    this.syncTaskMarkdown(sessionId, next);
    return { id: target.id };
  }

  async remove(sessionId: string, taskId: string): Promise<void> {
    const existing = await this.catalog.list(sessionId);
    const next = existing.filter((entry) => entry.id !== taskId);
    if (next.length !== existing.length) {
      await this.catalog.replace(sessionId, next);
      this.syncTaskMarkdown(sessionId, next);
    }
  }

  async clear(sessionId: string): Promise<void> {
     
    const existing = await this.catalog.list(sessionId);
    const remaining = existing.filter((entry) => entry.status !== "completed");
    if (remaining.length !== existing.length) {
      await this.catalog.replace(sessionId, remaining);
      this.syncTaskMarkdown(sessionId, remaining);
    }
  }

  async syncFromWorkflow(
    sessionId: string,
    tasks: ReadonlyArray<{ id?: unknown; title?: unknown; content?: unknown; status?: unknown; blockedBy?: unknown }>,
  ): Promise<void> {
    const now = new Date().toISOString();
    const depMap = new Map<string, string[]>();
    const mapped: TaskCatalogEntry[] = tasks.map((t, index) => {
      const id = String(t.id ?? `task-${index + 1}`);
      const rawStatus = String(t.status ?? "pending");
      const normalizedStatus =
        rawStatus === "done" || rawStatus === "completed"
          ? "completed"
          : rawStatus === "inProgress" || rawStatus === "in_progress"
            ? "in_progress"
            : "pending";
      const deps = Array.isArray(t.blockedBy) ? t.blockedBy.map(String).filter(Boolean) : [];
      if (deps.length > 0) depMap.set(id, deps);
      return {
        id,
        content: String(t.title ?? t.content ?? ""),
        status: normalizedStatus,
        createdAt: now,
        updatedAt: now,
        order: index,
      };
    });
    if (depMap.size > 0) this.blockedByBySession.set(sessionId, depMap);
    else this.blockedByBySession.delete(sessionId);
    await this.catalog.replace(sessionId, mapped);
  }
}

export function defaultTaskService(): TaskService {
  const dbPath = join(piHome(), "app.sqlite");
  const catalog = new TaskCatalog({ databasePath: dbPath });
  return new TaskService(catalog);
}

let sharedService: TaskService | null = null;

export function getSharedTaskService(): TaskService {
  return (sharedService ??= defaultTaskService());
}

export function resetSharedTaskServiceForTests(): void {
  sharedService = null;
}

export async function syncSessionTasksFromTool(
  sessionId: string,
  tasks: ReadonlyArray<{ id?: unknown; title?: unknown; content?: unknown; status?: unknown; blockedBy?: unknown }>,
): Promise<void> {
  await getSharedTaskService().syncFromWorkflow(sessionId, tasks);
}
