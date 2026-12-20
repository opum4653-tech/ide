/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain } from "electron";
import { slotManager } from "../../../agentSlot/slotManager";

import { assertMainFrameSender } from "../../../ipc/senderValidation";
import {
  absolutePath,
  recordValue,
  requiredBoolean,
  requiredString,
  throwWorkspaceIpcError,
} from "../../../ipc/validation";
import { sendSafe } from "../../../collaboration/sendSafe";
import { analyzeWorkspaceProject, getWorkspaceAnalysisStatus } from "../../../workspace/projectAnalyzer";
import type { AgentHostIpcDeps } from "./agentHostDeps";
import { emitRendererEvent } from "./agentHostProxy";

export function registerWorkspaceIpc(deps: AgentHostIpcDeps): void {
  const { agentHost, ensureAgentHost, getWindow } = deps;

  ipcMain.handle("workspace:list", async () => {
    if (!slotManager.hasActiveProvider() && slotManager.getSnapshot().status === "disabled") {
      return { items: [], archivedSessionIds: [] };
    }
    await ensureAgentHost();
    return {
      items: await agentHost.listWorkspaces(),
      archivedSessionIds: [...(agentHost.getContext()?.get("workspaceRegistry") as { archivedSessionIds?: readonly string[] } | undefined)?.archivedSessionIds ?? []],
    };
  });
  ipcMain.handle("workspace:create", async (_e, args: unknown) => {
    try {
      await ensureAgentHost();
      const input = recordValue(args, "workspace create payload");
      const targetPath = absolutePath(input.path, "path");
      const created = await agentHost.createWorkspace(targetPath, input.title === undefined ? undefined : requiredString(input.title, "title"));
      emitRendererEvent("app://workspaces-changed", { reason: "created", path: targetPath });
      return created;
    } catch (error) {
      throwWorkspaceIpcError(error);
    }
  });
  ipcMain.handle("workspace:rename", async (_e, args: unknown) => {
    try {
      await ensureAgentHost();
      const input = recordValue(args, "workspace rename payload");
      const workspace = await agentHost.renameWorkspace(requiredString(input.workspaceId, "workspaceId"), requiredString(input.title, "title"));
      emitRendererEvent("app://workspaces-changed", { reason: "renamed" });
      return { workspace };
    } catch (error) {
      throwWorkspaceIpcError(error);
    }
  });
  ipcMain.handle("workspace:delete", async (_e, args: unknown) => {
    try {
      await ensureAgentHost();
      const input = recordValue(args, "workspace delete payload");
      const deleted = await agentHost.deleteWorkspace(requiredString(input.workspaceId, "workspaceId"));
      emitRendererEvent("app://workspaces-changed", { reason: "deleted" });
      return { deleted };
    } catch (error) {
      throwWorkspaceIpcError(error);
    }
  });
  ipcMain.handle("workspace:insert-before", async (_e, args: unknown) => {
    try {
      await ensureAgentHost();
      const input = recordValue(args, "workspace reorder payload");
      const workspaceIds = await agentHost.insertWorkspaceBefore(
        requiredString(input.workspaceId, "workspaceId"),
        input.beforeWorkspaceId === undefined ? undefined : requiredString(input.beforeWorkspaceId, "beforeWorkspaceId"),
      );
      emitRendererEvent("app://workspaces-changed", { reason: "reordered" });
      return { workspaceIds };
    } catch (error) {
      throwWorkspaceIpcError(error);
    }
  });
  ipcMain.handle("workspace:insert-session-before", async (_e, args: unknown) => {
    const input = recordValue(args, "workspace session reorder payload");
    try {
      await ensureAgentHost();
      return {
        workspace: await agentHost.insertWorkspaceSessionBefore(
          requiredString(input.workspaceId, "workspaceId"),
          requiredString(input.sessionId, "sessionId"),
          input.beforeSessionId === undefined ? undefined : requiredString(input.beforeSessionId, "beforeSessionId"),
        ),
      };
    } catch (error) {
      throwWorkspaceIpcError(error, {
        workspaceId: typeof input.workspaceId === "string" ? input.workspaceId : "",
        sessionId: typeof input.sessionId === "string" ? input.sessionId : "",
        ...(typeof input.beforeSessionId === "string" ? { beforeSessionId: input.beforeSessionId } : {}),
      });
    }
  });
  ipcMain.handle("workspace:archive-session", async (_e, args: unknown) => {
    try {
      await ensureAgentHost();
      const input = recordValue(args, "workspace archive payload");
      return {
        archivedSessionIds: await agentHost.archiveWorkspaceSession(
          requiredString(input.sessionId, "sessionId"),
          input.archived === undefined ? true : requiredBoolean(input.archived, "archived"),
        ),
      };
    } catch (error) {
      throwWorkspaceIpcError(error);
    }
  });

  ipcMain.removeHandler("workspace:analyze");
  ipcMain.handle("workspace:analyze", async (e, args: unknown) => {
    assertMainFrameSender(e, getWindow, "workspace:analyze");
    try {
      const input = recordValue(args, "workspace analyze payload");
      const cwd = absolutePath(input.cwd, "cwd");
      const force = input.force === undefined ? false : requiredBoolean(input.force, "force");
      return await analyzeWorkspaceProject(cwd, {
        force,
        onProgress: (snapshot) => {
          const win = getWindow();
          if (win && !win.isDestroyed()) {
            sendSafe(win, "app://workspace-analysis", snapshot);
          }
        },
      });
    } catch (error) {
      throwWorkspaceIpcError(error);
    }
  });

  ipcMain.removeHandler("workspace:analysis-status");
  ipcMain.handle("workspace:analysis-status", async (e, args: unknown) => {
    assertMainFrameSender(e, getWindow, "workspace:analysis-status");
    try {
      const input = recordValue(args, "workspace analysis status payload");
      const cwd = absolutePath(input.cwd, "cwd");
      return getWorkspaceAnalysisStatus(cwd);
    } catch (error) {
      throwWorkspaceIpcError(error);
    }
  });
}
