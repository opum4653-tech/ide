/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain } from "electron";

import { assertMainFrameSender } from "../../../ipc/senderValidation";
import {
  permissionRules,
  recordValue,
  requiredBoolean,
  requiredString,
} from "../../../ipc/validation";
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
    return (await import("../../bridges/agentPermissionBridge")).agentPermissionBridge.readRules();
  });
  ipcMain.handle("permission_save", async (_e, args: { rules: unknown }) => {
    await ensureAgentHost();
    casdoorAuth.assertAuthorized({ capability: "team.workspace" });
    const input = recordValue(args, "permission_save payload");
    return (await import("../../bridges/agentPermissionBridge")).agentPermissionBridge.writeRules(permissionRules(input.rules) as never);
  });
  ipcMain.handle("permission:get-scope", async () => {
    const { getExecutionScope } = await import("../../core/executionScope");
    return { scope: getExecutionScope() };
  });
  ipcMain.handle("permission:set-scope", async (_e, args: { scope?: unknown }) => {
    const { setExecutionScope } = await import("../../core/executionScope");
    const nextScope = setExecutionScope(args?.scope);
    const { syncRunModeFromExecutionScope } = await import("../mainAgent/core/agentRuntimeConfig");
    const cfg = syncRunModeFromExecutionScope(nextScope);
    emitRendererEvent("app://agent-runtime-config-changed", cfg);
    return { scope: nextScope };
  });
  ipcMain.handle("agent:runtime-config-get", async (e) => {
    assertMainFrameSender(e, deps.getWindow, "agent:runtime-config-get");
    const { getAgentRuntimeConfig } = await import("../mainAgent/core/agentRuntimeConfig");
    return getAgentRuntimeConfig();
  });
  ipcMain.handle("agent:runtime-config-update", async (e, args: unknown) => {
    assertMainFrameSender(e, deps.getWindow, "agent:runtime-config-update");
    const { updateAgentRuntimeConfig } = await import("../mainAgent/core/agentRuntimeConfig");
    const patch = recordValue(args, "agent runtime config patch");
    const next = updateAgentRuntimeConfig(patch);
    emitRendererEvent("app://agent-runtime-config-changed", next);
    return next;
  });

  void import("../../../ipc/channelRouter").then(async ({ registerIpcChannel }) => {
    const { ProxyChannel } = await import("../../../../../base/parts/ipc/common/ipc");
    registerIpcChannel(
      "permission",
      ProxyChannel.fromService({
        async getScope() {
          const { getExecutionScope } = await import("../../core/executionScope");
          return { scope: getExecutionScope() };
        },
        async setScope(arg: { scope?: unknown } | unknown) {
          const { setExecutionScope } = await import("../../core/executionScope");
          const raw =
            arg && typeof arg === "object" && "scope" in arg
              ? (arg as { scope?: unknown }).scope
              : arg;
          const nextScope = setExecutionScope(raw);
          const { syncRunModeFromExecutionScope } = await import("../mainAgent/core/agentRuntimeConfig");
          const cfg = syncRunModeFromExecutionScope(nextScope);
          emitRendererEvent("app://agent-runtime-config-changed", cfg);
          return { scope: nextScope };
        },
        async getRuntimeConfig() {
          const { getAgentRuntimeConfig } = await import("../mainAgent/core/agentRuntimeConfig");
          return getAgentRuntimeConfig();
        },
        async updateRuntimeConfig(arg: unknown) {
          const { updateAgentRuntimeConfig } = await import("../mainAgent/core/agentRuntimeConfig");
          const patch = recordValue(arg, "agent runtime config patch");
          const next = updateAgentRuntimeConfig(patch);
          emitRendererEvent("app://agent-runtime-config-changed", next);
          return next;
        },
      }),
    );
  });
}
