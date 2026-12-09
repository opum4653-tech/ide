/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Mastra (`packages/core/src/background-tasks/`):
 *  Copyright (c) 2025 Kepler Software, Inc. — Licensed under the Apache License 2.0.
 *--------------------------------------------------------------------------------------------*/

import type { BrainBackgroundTaskRecord, BrainOpsStore } from "@app/storage";
import type { SignalLane } from "../signals/signalLane";

export class BackgroundTaskManager {
  private readonly controllers = new Map<string, AbortController>();

  constructor(
    private readonly opsStore: BrainOpsStore,
    private readonly signalLane: SignalLane,
  ) {}

  async adoptOrphanTasksOnBoot(): Promise<BrainBackgroundTaskRecord[]> {
    const orphans = this.opsStore.listActiveTasksForAdoption();
    const adopted: BrainBackgroundTaskRecord[] = [];
    for (const task of orphans) {
      const updated = await this.opsStore.updateTask(task.taskId, {
        status: "failed",
        error: "Background task was interrupted when App closed before completion.",
      });
      if (updated) {
        adopted.push(updated);
        if (updated.threadId) {
          await this.signalLane
            .sendSignal({
              threadId: updated.threadId,
              category: "reactive",
              transient: true,
              tagName: "backgroundTaskRecovered",
              contents: `Prior background task '${updated.title}' (${updated.taskId}) did not finish before restart.`,
              metadata: { taskId: updated.taskId, kind: updated.kind },
            })
            .catch(() => undefined);
        }
      }
    }
    return adopted;
  }

  async launchTask<T>(input: {
    sessionId: string;
    threadId?: string;
    kind: string;
    title: string;
    payload?: unknown;
    run: (signal: AbortSignal) => Promise<T>;
  }): Promise<BrainBackgroundTaskRecord> {
    const created = await this.opsStore.createTask({
      sessionId: input.sessionId,
      threadId: input.threadId,
      kind: input.kind,
      title: input.title,
      status: "running",
      pid: process.pid,
      payload: input.payload,
    });

    const controller = new AbortController();
    this.controllers.set(created.taskId, controller);

    void (async () => {
      try {
        const result = await input.run(controller.signal);
        const finalStatus = controller.signal.aborted ? "cancelled" : "completed";
        await this.opsStore.updateTask(created.taskId, {
          status: finalStatus,
          result: result === undefined ? { ok: true } : result,
        });
        if (input.threadId) {
          await this.signalLane.sendSignal({
            threadId: input.threadId,
            category: "reactive",
            transient: true,
            tagName: "backgroundTaskCompleted",
            contents: `Background task '${input.title}' (${created.taskId}) ${finalStatus}. Result: ${JSON.stringify(result ?? { ok: true }).slice(0, 1200)}`,
            metadata: { taskId: created.taskId, status: finalStatus },
          });
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const status = controller.signal.aborted ? "cancelled" : "failed";
        await this.opsStore.updateTask(created.taskId, { status, error: message });
        if (input.threadId) {
          await this.signalLane.sendSignal({
            threadId: input.threadId,
            category: "reactive",
            transient: true,
            tagName: "backgroundTaskFailed",
            contents: `Background task '${input.title}' (${created.taskId}) ${status}: ${message}`,
            metadata: { taskId: created.taskId, status },
          });
        }
      } finally {
        this.controllers.delete(created.taskId);
      }
    })();

    return created;
  }

  async cancelTask(taskId: string): Promise<boolean> {
    const controller = this.controllers.get(taskId);
    if (controller) {
      controller.abort();
      this.controllers.delete(taskId);
    }
    const updated = await this.opsStore.updateTask(taskId, { status: "cancelled", error: "Cancelled by user" });
    return Boolean(updated);
  }

  listTasks(sessionId?: string): BrainBackgroundTaskRecord[] {
    return this.opsStore.listTasks(sessionId);
  }

  dispose(): void {
    for (const c of this.controllers.values()) c.abort();
    this.controllers.clear();
  }
}
