/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain } from "electron";

import { ProxyChannel } from "../../../../base/parts/ipc/common/ipc";
import { registerIpcChannel } from "../channelRouter";
import { assertMainFrameSender } from "../senderValidation";
import {
  permissionRules,
  recordValue,
  requiredBoolean,
  requiredString,
} from "../validation";
import type { AgentHostIpcDeps } from "./agentHostDeps";
import { emitRendererEvent } from "./agentHostProxy";

export function registerPermissionIpc(deps: AgentHostIpcDeps): void {
  const { agentHost, casdoorAuth, ensureAgentHost } = deps;

  ipcMain.handle("agent:resolve-permission", async (_e, args: { requestId: string; optionId?: string; cancelled?: boolean }) => {
    const input = recordValue(args, "permission response payload");
    const cancelled = input.cancelled === undefined ? false : requiredBoolean(input.cancelled, "cancelled");
    const optionId = input.optionId === undefined || input.optionId === null ? undefined : requiredString(input.optionId, "optionId");
    const value = cancelled || optionId === undefined || optionId === "deny"
      ? false
      : optionId === "allow_always"
        ? { decision: "allow_always" as const }
        : optionId === "allow_session"
          ? { decision: "allow_session" as const }
          : optionId === "allow"
            ? true
            : false;
    return { ok: agentHost.resolveUiRequest(requiredString(input.requestId, "requestId"), value) };
  });
  ipcMain.handle("agent:resolve-question", async (_e, args: { requestId: string; answers?: Record<string, string | string[]>; annotations?: Record<string, { preview?: string; notes?: string }>; cancelled?: boolean }) => {
    const input = recordValue(args, "question response payload");
    const cancelled = input.cancelled === undefined ? false : requiredBoolean(input.cancelled, "cancelled");
    const answers = input.answers === undefined ? {} : recordValue(input.answers, "answers");
    const annotations = input.annotations === undefined ? {} : recordValue(input.annotations, "annotations");
    const normalizedAnswers = Object.fromEntries(
      Object.entries(answers).map(([key, value]) => [
        key,
        typeof value === "string" || (Array.isArray(value) && value.every((item) => typeof item === "string")) ? value : String(value),
      ]),
    );
    const normalizedAnnotations = Object.fromEntries(
      Object.entries(annotations).map(([key, value]) => [key, recordValue(value, `annotations.${key}`)]),
    );
    return {
      ok: agentHost.resolveUiRequest(
        requiredString(input.requestId, "requestId"),
        cancelled
          ? undefined
          : {
              answers: normalizedAnswers as Record<string, string | string[]>,
              annotations: normalizedAnnotations as Record<string, { preview?: string; notes?: string }>,
            },
      ),
    };
  });
  ipcMain.handle("permission_list", async () => {
    await ensureAgentHost();
    casdoorAuth.assertAuthorized({ capability: "team.workspace" });
    return (await import("../../../../platform/agent/node/permissions/agentPermissionBridge")).agentPermissionBridge.readRules();
  });
  ipcMain.handle("permission_save", async (_e, args: { rules: unknown }) => {
    await ensureAgentHost();
    casdoorAuth.assertAuthorized({ capability: "team.workspace" });
    const input = recordValue(args, "permission_save payload");
    return (await import("../../../../platform/agent/node/permissions/agentPermissionBridge")).agentPermissionBridge.writeRules(permissionRules(input.rules) as never);
  });
  ipcMain.handle("permission:get-scope", async (_e, args?: { sessionId?: unknown }) => {
    const { getSessionExecutionScope } = await import("../../../../platform/agent/node/tools/executionScope");
    const sessionId = typeof args?.sessionId === "string" ? args.sessionId : undefined;
    return { scope: getSessionExecutionScope(sessionId), ...(sessionId ? { sessionId } : {}) };
  });
  ipcMain.handle("permission:set-scope", async (_e, args: { scope?: unknown; sessionId?: unknown }) => {
    const { setSessionExecutionScope } = await import("../../../../platform/agent/node/tools/executionScope");
    const sessionId = typeof args?.sessionId === "string" ? args.sessionId : undefined;
    const nextScope = setSessionExecutionScope(sessionId, args?.scope);
    const { syncRunModeFromExecutionScope } = await import("../../../../platform/agent/node/agent/agentRuntimeConfig");
    const cfg = syncRunModeFromExecutionScope(nextScope);
    emitRendererEvent("app://agent-runtime-config-changed", cfg);
    return { scope: nextScope, ...(sessionId ? { sessionId } : {}) };
  });
  ipcMain.handle("agent:runtime-config-get", async (e) => {
    assertMainFrameSender(e, deps.getWindow, "agent:runtime-config-get");
    const { getAgentRuntimeConfig } = await import("../../../../platform/agent/node/agent/agentRuntimeConfig");
    return getAgentRuntimeConfig();
  });
  ipcMain.handle("agent:runtime-config-update", async (e, args: unknown) => {
    assertMainFrameSender(e, deps.getWindow, "agent:runtime-config-update");
    const { updateAgentRuntimeConfig } = await import("../../../../platform/agent/node/agent/agentRuntimeConfig");
    const patch = recordValue(args, "agent runtime config patch");
    const next = updateAgentRuntimeConfig(patch);
    if (patch.computerUseCursorTheme !== undefined) {
      void import("../../window/computerUse")
        .then((m) => m.syncCursorOverlayTheme(next.computerUseCursorTheme))
        .catch(() => undefined);
    }
    emitRendererEvent("app://agent-runtime-config-changed", next);
    return next;
  });

  registerIpcChannel(
    "permission",
    ProxyChannel.fromService({
      async getScope(arg?: { sessionId?: unknown } | unknown) {
        const { getSessionExecutionScope } = await import("../../../../platform/agent/node/tools/executionScope");
        const sessionId = arg && typeof arg === "object" && "sessionId" in arg && typeof (arg as { sessionId?: unknown }).sessionId === "string"
          ? (arg as { sessionId: string }).sessionId
          : undefined;
        return { scope: getSessionExecutionScope(sessionId), ...(sessionId ? { sessionId } : {}) };
      },
      async setScope(arg: { scope?: unknown; sessionId?: unknown } | unknown) {
        const { setSessionExecutionScope } = await import("../../../../platform/agent/node/tools/executionScope");
        const raw =
          arg && typeof arg === "object" && "scope" in arg
            ? (arg as { scope?: unknown }).scope
            : arg;
        const sessionId = arg && typeof arg === "object" && "sessionId" in arg && typeof (arg as { sessionId?: unknown }).sessionId === "string"
          ? (arg as { sessionId: string }).sessionId
          : undefined;
        const nextScope = setSessionExecutionScope(sessionId, raw);
        const { syncRunModeFromExecutionScope } = await import("../../../../platform/agent/node/agent/agentRuntimeConfig");
        const cfg = syncRunModeFromExecutionScope(nextScope);
        emitRendererEvent("app://agent-runtime-config-changed", cfg);
        return { scope: nextScope, ...(sessionId ? { sessionId } : {}) };
      },
      async getRuntimeConfig() {
        const { getAgentRuntimeConfig } = await import("../../../../platform/agent/node/agent/agentRuntimeConfig");
        return getAgentRuntimeConfig();
      },
      async updateRuntimeConfig(arg: unknown) {
        const { updateAgentRuntimeConfig } = await import("../../../../platform/agent/node/agent/agentRuntimeConfig");
        const patch = recordValue(arg, "agent runtime config patch");
        const next = updateAgentRuntimeConfig(patch);
        if (patch.computerUseCursorTheme !== undefined) {
          void import("../../window/computerUse")
            .then((m) => m.syncCursorOverlayTheme(next.computerUseCursorTheme))
            .catch(() => undefined);
        }
        emitRendererEvent("app://agent-runtime-config-changed", next);
        return next;
      },
    }),
  );
}
