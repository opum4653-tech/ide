/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { TaskCatalog, type TaskCatalogEntry } from "@ninide/storage";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

import { piHome } from "./hostPaths";

export interface TaskServiceEntry {
  id: string;
  content: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  order: number;
}

export class TaskService {
  constructor(private readonly catalog: TaskCatalog) {}

  async list(sessionId: string): Promise<TaskServiceEntry[]> {
    return await this.catalog.list(sessionId);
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
    await this.catalog.replace(sessionId, [...existing, entry]);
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
    return { id: target.id };
  }

  async remove(sessionId: string, taskId: string): Promise<void> {
    const existing = await this.catalog.list(sessionId);
    const next = existing.filter((entry) => entry.id !== taskId);
    if (next.length !== existing.length) {
      await this.catalog.replace(sessionId, next);
    }
  }

  async clear(sessionId: string): Promise<void> {
     
    const existing = await this.catalog.list(sessionId);
    const remaining = existing.filter((entry) => entry.status !== "completed");
    if (remaining.length !== existing.length) {
      await this.catalog.replace(sessionId, remaining);
    }
  }

  async syncFromWorkflow(
    sessionId: string,
    tasks: ReadonlyArray<{ id?: unknown; title?: unknown; content?: unknown; status?: unknown }>,
  ): Promise<void> {
    const now = new Date().toISOString();
    const mapped: TaskCatalogEntry[] = tasks.map((t, index) => {
      const rawStatus = String(t.status ?? "pending");
      const normalizedStatus =
        rawStatus === "done" || rawStatus === "completed"
          ? "completed"
          : rawStatus === "inProgress" || rawStatus === "in_progress"
            ? "in_progress"
            : "pending";
      return {
        id: String(t.id ?? `task-${index + 1}`),
        content: String(t.title ?? t.content ?? ""),
        status: normalizedStatus,
        createdAt: now,
        updatedAt: now,
        order: index,
      };
    });
    await this.catalog.replace(sessionId, mapped);
  }
}

export function defaultTaskService(): TaskService {
  const dbPath = join(piHome(), "ninide.sqlite");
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
  tasks: ReadonlyArray<{ id?: unknown; title?: unknown; content?: unknown; status?: unknown }>,
): Promise<void> {
  await getSharedTaskService().syncFromWorkflow(sessionId, tasks);
}
