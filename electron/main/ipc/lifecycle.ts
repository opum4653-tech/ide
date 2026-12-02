/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain } from "electron";

import { generateTraceId } from "@ninide/logging-shared";

import {
  hostDispatched,
  hostFailed,
  hostReceived,
} from "../host/agentHostLog";
import {
  absolutePath,
  optionalString,
  recordValue,
  requiredString,
} from "./validation";
import type { AgentHostIpcDeps } from "./agentHostDeps";

export function registerLifecycleIpc(deps: AgentHostIpcDeps): void {
  const { agentHost, ensureAgentHost } = deps;

  ipcMain.handle("agent:new-session", async (_e, input?: string | { cwd?: string; modelId?: string; traceId?: string }) => {
    await ensureAgentHost();
    const payload = typeof input === "string" ? undefined : recordValue(input, "agent:new-session payload");
     
    const cwd = typeof input === "string"
      ? absolutePath(input, "cwd")
      : payload?.cwd === undefined || payload?.cwd === null ? agentHost.getCwd() : absolutePath(payload.cwd, "cwd");
    const modelId = payload?.modelId === undefined ? undefined : requiredString(payload.modelId, "modelId");
    const traceId = optionalString((typeof input === "string" ? undefined : payload?.traceId), "traceId") ?? generateTraceId();
    hostReceived("agent:new-session", traceId);
    try {
      const result = await agentHost.newSession(cwd, modelId, { traceId });
      hostDispatched("agent:new-session", traceId);
      return result;
    } catch (err) {
      hostFailed("agent:new-session", traceId, err);
      throw err;
    }
  });

  ipcMain.handle("agent:ensure-new-session", async (_e, input?: string | { cwd?: string; modelId?: string; traceId?: string }) => {
    await ensureAgentHost();
    const payload = typeof input === "string" ? undefined : recordValue(input, "agent:ensure-new-session payload");
    const cwd = typeof input === "string"
      ? absolutePath(input, "cwd")
      : payload?.cwd === undefined || payload?.cwd === null ? agentHost.getCwd() : absolutePath(payload.cwd, "cwd");
    const modelId = payload?.modelId === undefined ? undefined : requiredString(payload.modelId, "modelId");
    const traceId = optionalString((typeof input === "string" ? undefined : payload?.traceId), "traceId") ?? generateTraceId();
    hostReceived("agent:ensure-new-session", traceId);
    try {
      const result = await agentHost.ensureNewSession(cwd, modelId, { traceId });
      hostDispatched("agent:ensure-new-session", traceId);
      return result;
    } catch (err) {
      hostFailed("agent:ensure-new-session", traceId, err);
      throw err;
    }
  });

  ipcMain.handle("agent:init", async (_e, cwd?: string | { cwd?: string; traceId?: string }) => {
    const opts = typeof cwd === "object" && cwd !== null ? cwd : undefined;
    const normalizedCwd = (typeof cwd === "string" ? cwd : opts?.cwd) === undefined
      ? undefined
      : absolutePath(typeof cwd === "string" ? cwd : opts?.cwd, "cwd");
    const traceId = optionalString(opts?.traceId, "traceId") ?? generateTraceId();
    hostReceived("agent:init", traceId);
    try {
      await agentHost.init(normalizedCwd ? { cwd: normalizedCwd, traceId } : { traceId });
      const auth = await agentHost.authStatus();
      hostDispatched("agent:init", traceId);
      return {
        ok: true,
        cwd: agentHost.getCwd(),
        auth,
        agentVersion: process.versions.electron,
        defaultModelId: agentHost.getModel() ? `${agentHost.getModel()?.provider}/${agentHost.getModel()?.id}` : undefined,
      };
    } catch (err) {
      hostFailed("agent:init", traceId, err);
      throw err;
    }
  });

  ipcMain.handle("agent:dispose", async () => {
    await agentHost.dispose();
    return { ok: true };
  });
}
