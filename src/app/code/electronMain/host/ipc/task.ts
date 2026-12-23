/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain, type BrowserWindow } from "electron";

import { wrapIpcHandler } from "../../ipc/wrap";
import {
  optionalString,
  recordValue,
  requiredString,
} from "../../ipc/validation";
import { slotManager } from "../../agentSlot/slotManager";
import type { AgentHostIpcDeps } from "./agentHostDeps";
import { ensureAgentHostLoaded } from "./agentHostProxy";
import { getSharedTaskService, resetSharedTaskServiceForTests, type TaskService } from "../../../../../../packages/agents/main/src/core/taskService";

function isSlotDisabled(): boolean {
  return process.env.APP_AGENT_DISABLED === "1" || process.env.APP_STANDALONE === "1" || slotManager.getSnapshot().status === "disabled";
}

export function registerTaskIpc(deps: AgentHostIpcDeps): void {
  const { agentHost } = deps;

  // `listRunningTasks()` / `killTask()` only touch the in-memory task registry.
  // They must not wait for `agentHost.waitUntilReady()` (full model/session init):
  // that made a trivial, usually-empty list block the renderer's first paint and
  // left the bottom "running tasks" skeleton card visible until init finished.
  // Loading the host module alone is enough, and is synchronous once bound.
  const tasksReady = () => ensureAgentHostLoaded();

  ipcMain.handle("tasks_list", async () => {
    if (isSlotDisabled()) return [];
    await tasksReady();
    return agentHost.listRunningTasks();
  });
  ipcMain.handle("task_kill", async (_e, args: { taskId: string }) => {
    if (isSlotDisabled()) return { ok: false, error: "Agent disabled" };
    await tasksReady();
    return agentHost.killTask(requiredString(recordValue(args, "task kill payload").taskId, "task id"));
  });
}

function sessionTasks(): TaskService {
  return getSharedTaskService();
}

export function __resetTodoServiceForTests(): void {
  resetSharedTaskServiceForTests();
}

export function registerSessionTaskIpc(getWindow?: () => BrowserWindow | null): void {
  const emitTaskUpdate = (sessionId: string) => {
    const win = getWindow?.();
    if (win && !win.isDestroyed()) {
      win.webContents.send("pi://task-update", { sessionId });
    }
  };

  wrapIpcHandler("tasks:list", async (_e, args: unknown) => {
    const input = recordValue(args, "tasks:list payload");
    return sessionTasks().list(requiredString(input.sessionId, "sessionId"));
  });

  wrapIpcHandler("tasks:add", async (_e, args: unknown) => {
    const input = recordValue(args, "tasks:add payload");
    const sessionId = requiredString(input.sessionId, "sessionId");
    const title = requiredString(input.title ?? input.content, "title");
    const added = await sessionTasks().add(sessionId, title);
    emitTaskUpdate(sessionId);
    return added;
  });

  wrapIpcHandler("tasks:update", async (_e, args: unknown) => {
    const input = recordValue(args, "tasks:update payload");
    const sessionId = requiredString(input.sessionId, "sessionId");
    const id = requiredString(input.id, "id");
    const patch = recordValue(input.patch ?? {}, "tasks:update patch");
    const status = optionalString(patch.status, "status");
    const updated = await sessionTasks().update(sessionId, id, status ? { status } : {});
    emitTaskUpdate(sessionId);
    return updated;
  });

  wrapIpcHandler("tasks:delete", async (_e, args: unknown) => {
    const input = recordValue(args, "tasks:delete payload");
    const sessionId = requiredString(input.sessionId, "sessionId");
    const id = requiredString(input.id, "id");
    await sessionTasks().remove(sessionId, id);
    emitTaskUpdate(sessionId);
    return { ok: true };
  });

  wrapIpcHandler("tasks:clear-completed", async (_e, args: unknown) => {
    const input = recordValue(args, "tasks:clear-completed payload");
    const sessionId = requiredString(input.sessionId, "sessionId");
    await sessionTasks().clear(sessionId);
    emitTaskUpdate(sessionId);
    return { ok: true };
  });
}
