 















import { ipcMain } from "electron";

import { wrapIpcHandler } from "./_wrap";
import {
  optionalString,
  recordValue,
  requiredString,
} from "./validation";
import type { AgentHostIpcDeps } from "./_agent-host-deps";
import { ensureAgentHostLoaded } from "./agent-host-proxy";
import { defaultTaskService, type TaskService } from "../agent/host-modules/task-service";

export function registerTaskIpc(deps: AgentHostIpcDeps): void {
  const { agentHost } = deps;

  // `listRunningTasks()` / `killTask()` only touch the in-memory task registry.
  // They must not wait for `agentHost.waitUntilReady()` (full model/session init):
  // that made a trivial, usually-empty list block the renderer's first paint and
  // left the bottom "running tasks" skeleton card visible until init finished.
  // Loading the host module alone is enough, and is synchronous once bound.
  const tasksReady = () => ensureAgentHostLoaded();

  ipcMain.handle("tasks_list", async () => {
    await tasksReady();
    return agentHost.listRunningTasks();
  });
  ipcMain.handle("task_kill", async (_e, args: { taskId: string }) => {
    await tasksReady();
    return agentHost.killTask(requiredString(recordValue(args, "task kill payload").taskId, "task id"));
  });
}

 
let todoService: TaskService | null = null;
function sessionTasks(): TaskService {
  return (todoService ??= defaultTaskService());
}

 
export function __resetTodoServiceForTests(): void {
  todoService = null;
}

export function registerSessionTaskIpc(): void {
  wrapIpcHandler("tasks:list", async (_e, args: unknown) => {
    const input = recordValue(args, "tasks:list payload");
    return sessionTasks().list(requiredString(input.sessionId, "sessionId"));
  });

  wrapIpcHandler("tasks:add", async (_e, args: unknown) => {
    const input = recordValue(args, "tasks:add payload");
    const sessionId = requiredString(input.sessionId, "sessionId");
    const title = requiredString(input.title ?? input.content, "title");
    return sessionTasks().add(sessionId, title);
  });

  wrapIpcHandler("tasks:update", async (_e, args: unknown) => {
    const input = recordValue(args, "tasks:update payload");
    const sessionId = requiredString(input.sessionId, "sessionId");
    const id = requiredString(input.id, "id");
    const patch = recordValue(input.patch ?? {}, "tasks:update patch");
    const status = optionalString(patch.status, "status");
    return sessionTasks().update(sessionId, id, status ? { status } : {});
  });

  wrapIpcHandler("tasks:delete", async (_e, args: unknown) => {
    const input = recordValue(args, "tasks:delete payload");
    const sessionId = requiredString(input.sessionId, "sessionId");
    const id = requiredString(input.id, "id");
    await sessionTasks().remove(sessionId, id);
    return { ok: true };
  });

  wrapIpcHandler("tasks:clear-completed", async (_e, args: unknown) => {
    const input = recordValue(args, "tasks:clear-completed payload");
    await sessionTasks().clear(requiredString(input.sessionId, "sessionId"));
    return { ok: true };
  });
}