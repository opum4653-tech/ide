/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain } from "electron";

import { generateTraceId } from "@app/logging-shared";
import { resolveDisabledAgentInitResult } from "@app/platform-agent/common";
import { slotManager } from "../../agentSlot/slotManager";

import {
  hostDispatched,
  hostFailed,
  hostReceived,
} from "../../../../../../packages/agents/main/src/agentHostLog";
import {
  absolutePath,
  optionalString,
  recordValue,
  requiredString,
} from "../../ipc/validation";
import type { AgentHostIpcDeps } from "./agentHostDeps";

export function registerLifecycleIpc(deps: AgentHostIpcDeps): void {
  const { agentHost, ensureAgentHost } = deps;

  ipcMain.handle("agent:new-session", async (_e, input?: string | { cwd?: string; modelId?: string; traceId?: string }) => {
    const payload = typeof input === "string" || input === undefined || input === null
      ? undefined
      : recordValue(input, "agent:new-session payload");
    const activeProvider = slotManager.getActiveProvider();
    if (!activeProvider && slotManager.getSnapshot().status === "disabled") {
      throw new Error("No AI agent attached (standalone workspace mode). Enable an agent in Settings -> Agents.");
    }
    if (activeProvider && !slotManager.hasBuiltinActive()) {
      const requestedCwd = typeof input === "string"
        ? absolutePath(input, "cwd")
        : payload?.cwd === undefined || payload?.cwd === null ? (activeProvider.getCwd() ?? process.cwd()) : absolutePath(payload.cwd, "cwd");
      const modelId = payload?.modelId === undefined ? undefined : requiredString(payload.modelId, "modelId");
      const traceId = optionalString((typeof input === "string" ? undefined : payload?.traceId), "traceId") ?? generateTraceId();
      return activeProvider.createSession(requestedCwd, { modelId, traceId });
    }
    await ensureAgentHost();
     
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
    const payload = typeof input === "string" || input === undefined || input === null
      ? undefined
      : recordValue(input, "agent:ensure-new-session payload");
    const activeProvider = slotManager.getActiveProvider();
    if (!activeProvider && slotManager.getSnapshot().status === "disabled") {
      throw new Error("No AI agent attached (standalone workspace mode). Enable an agent in Settings -> Agents.");
    }
    if (activeProvider && !slotManager.hasBuiltinActive()) {
      const requestedCwd = typeof input === "string"
        ? absolutePath(input, "cwd")
        : payload?.cwd === undefined || payload?.cwd === null ? (activeProvider.getCwd() ?? process.cwd()) : absolutePath(payload.cwd, "cwd");
      const modelId = payload?.modelId === undefined ? undefined : requiredString(payload.modelId, "modelId");
      const traceId = optionalString((typeof input === "string" ? undefined : payload?.traceId), "traceId") ?? generateTraceId();
      return activeProvider.createSession(requestedCwd, { modelId, traceId });
    }
    await ensureAgentHost();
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
    slotManager.ensureBuiltinRegistered();
    const activeProviderId = slotManager.getActiveProviderId();
    if (!activeProviderId && slotManager.getSnapshot().status === "disabled") {
      return resolveDisabledAgentInitResult(normalizedCwd);
    }
    if (activeProviderId && activeProviderId !== "builtin") {
      const outcome = await slotManager.initActive(normalizedCwd ? { cwd: normalizedCwd, traceId } : { traceId });
      return {
        ok: outcome.ok,
        providerId: outcome.providerId,
        providerName: outcome.providerName,
        noAgentActive: outcome.noAgentActive,
        cwd: outcome.cwd ?? normalizedCwd ?? "",
        auth: {
          ready: outcome.authenticated,
          hasAuthFile: outcome.authenticated,
          providers: outcome.providerId ? [outcome.providerId] : [],
          reason: outcome.reason,
        },
        agentVersion: process.versions.electron,
      };
    }
    try {
      await ensureAgentHost();
      await agentHost.init(normalizedCwd ? { cwd: normalizedCwd, traceId } : { traceId });
      const auth = await agentHost.authStatus();
      return {
        ok: true,
        providerId: "builtin",
        providerName: "Built-in Coding Agent",
        cwd: agentHost.getCwd(),
        auth,
        agentVersion: process.versions.electron,
        defaultModelId: agentHost.getModel() ? `${agentHost.getModel()?.provider}/${agentHost.getModel()?.id}` : undefined,
      };
    } catch (err) {
      throw err;
    }
  });

  ipcMain.handle("agent:dispose", async () => {
    if (slotManager.hasActiveProvider() && !slotManager.hasBuiltinActive()) {
      await slotManager.disposeActive();
      return { ok: true };
    }
    await agentHost.dispose();
    return { ok: true };
  });
}
