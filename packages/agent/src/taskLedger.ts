/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { StoragePort } from "./ports";

export type TaskItemStatus = "pending" | "in_progress" | "completed" | "blocked";

export interface PortableTaskItem {
  readonly id: string;
  readonly subject: string;
  readonly description?: string;
  readonly status: TaskItemStatus;
  readonly dependsOn?: readonly string[];
  readonly owner?: string;
  readonly teamId?: string;
  readonly updatedAt: number;
}

export type TaskManageAction = "list" | "set" | "add" | "update" | "complete" | "clear";

export interface TaskManageRequest {
  readonly sessionId?: string;
  readonly action: TaskManageAction;
  readonly items?: readonly {
    readonly id?: string;
    readonly subject: string;
    readonly description?: string;
    readonly status?: TaskItemStatus;
    readonly dependsOn?: readonly string[];
    readonly owner?: string;
    readonly teamId?: string;
  }[];
  readonly taskId?: string;
  readonly status?: TaskItemStatus;
  readonly subject?: string;
  readonly description?: string;
}

export interface TaskManageResult {
  readonly ok: boolean;
  readonly action: TaskManageAction;
  readonly tasks: readonly PortableTaskItem[];
  readonly message: string;
}

const TASK_STORAGE_SCOPE = "agentTaskLedger";

/**
 * In-memory and StoragePort-backed task ledger.
 * Never writes `.app` or host-specific dotfolders into a target workspace directory.
 */
export class TaskLedger {
  private readonly sessions = new Map<string, PortableTaskItem[]>();

  constructor(private readonly storage?: StoragePort) {}

  async list(sessionId = "default"): Promise<readonly PortableTaskItem[]> {
    const sid = sessionId.trim() || "default";
    const cached = this.sessions.get(sid);
    if (cached) return cached;
    if (this.storage) {
      const persisted = await this.storage.load<PortableTaskItem[]>(TASK_STORAGE_SCOPE, sid);
      if (Array.isArray(persisted)) {
        this.sessions.set(sid, persisted);
        return persisted;
      }
    }
    return [];
  }

  async manage(request: TaskManageRequest, now = Date.now()): Promise<TaskManageResult> {
    const sid = request.sessionId?.trim() || "default";
    const current = [...(await this.list(sid))];

    if (request.action === "list") {
      return { ok: true, action: "list", tasks: current, message: `${current.length} task(s)` };
    }

    if (request.action === "clear") {
      this.sessions.set(sid, []);
      if (this.storage) {
        if (this.storage.delete) await this.storage.delete(TASK_STORAGE_SCOPE, sid);
        else await this.storage.save(TASK_STORAGE_SCOPE, sid, []);
      }
      return { ok: true, action: "clear", tasks: [], message: "Task ledger cleared" };
    }

    if (request.action === "set") {
      const replaced: PortableTaskItem[] = (request.items ?? []).map((item, idx) => ({
        id: item.id?.trim() || `t${idx + 1}`,
        subject: item.subject.trim(),
        ...(item.description ? { description: item.description } : {}),
        status: item.status ?? "pending",
        ...(item.dependsOn?.length ? { dependsOn: [...item.dependsOn] } : {}),
        ...(item.owner ? { owner: item.owner } : {}),
        ...(item.teamId ? { teamId: item.teamId } : {}),
        updatedAt: now,
      }));
      this.sessions.set(sid, replaced);
      if (this.storage) await this.storage.save(TASK_STORAGE_SCOPE, sid, replaced);
      return { ok: true, action: "set", tasks: replaced, message: `Set ${replaced.length} task(s)` };
    }

    if (request.action === "add") {
      const subject = request.subject?.trim() || request.items?.[0]?.subject?.trim();
      if (!subject) {
        return { ok: false, action: "add", tasks: current, message: "Task subject is required" };
      }
      const next: PortableTaskItem = {
        id: request.taskId?.trim() || `t${current.length + 1}`,
        subject,
        ...(request.description ? { description: request.description } : {}),
        status: request.status ?? "pending",
        updatedAt: now,
      };
      const updated = [...current, next];
      this.sessions.set(sid, updated);
      if (this.storage) await this.storage.save(TASK_STORAGE_SCOPE, sid, updated);
      return { ok: true, action: "add", tasks: updated, message: `Added task ${next.id}` };
    }

    const targetId = request.taskId?.trim();
    if (!targetId) {
      return { ok: false, action: request.action, tasks: current, message: "taskId is required" };
    }
    const index = current.findIndex((item) => item.id === targetId);
    if (index < 0) {
      return { ok: false, action: request.action, tasks: current, message: `Unknown task: ${targetId}` };
    }
    const existing = current[index]!;
    const patched: PortableTaskItem = {
      ...existing,
      ...(request.subject !== undefined ? { subject: request.subject.trim() } : {}),
      ...(request.description !== undefined ? { description: request.description } : {}),
      status: request.action === "complete" ? "completed" : (request.status ?? existing.status),
      updatedAt: now,
    };
    const updated = [...current];
    updated[index] = patched;
    this.sessions.set(sid, updated);
    if (this.storage) await this.storage.save(TASK_STORAGE_SCOPE, sid, updated);
    return { ok: true, action: request.action, tasks: updated, message: `Updated task ${targetId}` };
  }
}
