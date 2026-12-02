/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { closeStorage, openStorage, SettingsStore, type OpenStorageResult } from "@ninide/storage";
import type { TaskLifecyclePersistence, TaskLifecycleState } from "@ninide/plugin-host";

export const TASK_LIFECYCLE_NAMESPACE = "ninide.task-lifecycle.v1";

export class SqliteTaskLifecyclePersistence implements TaskLifecyclePersistence {
  private storage: Promise<OpenStorageResult> | undefined;

  constructor(private readonly databasePath: string) {}

  private async store(): Promise<SettingsStore> {
    if (!this.storage) this.storage = openStorage({ filePath: this.databasePath, appVersion: "ninide-task-lifecycle" });
    const opened = await this.storage;
    return new SettingsStore({ driver: opened.driver });
  }

  async read(taskId: string): Promise<TaskLifecycleState | null> {
    const stored = (await this.store()).getStrict(TASK_LIFECYCLE_NAMESPACE, taskId);
    return stored?.value as TaskLifecycleState | null ?? null;
  }

  async write(state: TaskLifecycleState): Promise<void> {
    await (await this.store()).setAsync(TASK_LIFECYCLE_NAMESPACE, state.taskId, state, 1);
  }

  async close(): Promise<void> {
    await closeStorage(this.storage);
    this.storage = undefined;
  }
}
