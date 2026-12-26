/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { TaskCatalog, type TaskCatalogEntry } from "../node/sqlite/taskCatalog";
import { redactStorageValue } from "../node/driver/redact";

export interface TaskBootstrapSnapshot {
  schema: "app.storage-task-bootstrap.v1";
  sessionId: string;
  tasks: TaskCatalogEntry[];
  capturedAt: string;
}

export function redactTaskSnapshot(snapshot: TaskBootstrapSnapshot): TaskBootstrapSnapshot {
  return {
    ...snapshot,
    tasks: snapshot.tasks.map((task) => ({ ...task, content: String(redactStorageValue(task.content) ?? "") })),
  };
}

export class TaskBootstrapStore {
  private catalog?: TaskCatalog;

  constructor(private readonly options: { databasePath: string; appVersion?: string; now?: () => string }) {}

  private catalogInstance(): TaskCatalog {
    return (this.catalog ??= new TaskCatalog({ databasePath: this.options.databasePath, ...(this.options.appVersion ? { appVersion: this.options.appVersion } : {}) }));
  }

  async snapshot(sessionId: string): Promise<TaskBootstrapSnapshot> {
    const tasks = await this.catalogInstance().list(sessionId);
    const capturedAt = (this.options.now ?? (() => new Date().toISOString()))();
    return redactTaskSnapshot({ schema: "app.storage-task-bootstrap.v1", sessionId, tasks, capturedAt });
  }

  async close(): Promise<void> {
    const catalog = this.catalog;
    this.catalog = undefined;
    if (!catalog) return;
    await catalog.close();
  }
}
