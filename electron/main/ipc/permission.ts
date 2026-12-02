/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain } from "electron";

import {
  permissionRules,
  recordValue,
  requiredBoolean,
  requiredString,
} from "./validation";
import type { AgentHostIpcDeps } from "./agentHostDeps";

export function registerPermissionIpc(deps: AgentHostIpcDeps): void {
  const { agentHost, casdoorAuth, ensureAgentHost } = deps;

  ipcMain.handle("agent:resolve-permission", async (_e, args: { requestId: string; optionId?: string; cancelled?: boolean }) => {
    const input = recordValue(args, "permission response payload");
    const cancelled = input.cancelled === undefined ? false : requiredBoolean(input.cancelled, "cancelled");
    const optionId = input.optionId === undefined || input.optionId === null ? undefined : requiredString(input.optionId, "optionId");
    const value = cancelled || optionId === undefined || optionId === "deny"
      ? false
      : optionId === "allow_always" ? { decision: "allow_always" as const } : optionId === "allow" ? true : false;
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
    return (await import("../host/agentPermissionBridge")).agentPermissionBridge.readRules();
  });
  ipcMain.handle("permission_save", async (_e, args: { rules: unknown }) => {
    await ensureAgentHost();
    casdoorAuth.assertAuthorized({ capability: "team.workspace" });
    const input = recordValue(args, "permission_save payload");
    return (await import("../host/agentPermissionBridge")).agentPermissionBridge.writeRules(permissionRules(input.rules) as never);
  });
  ipcMain.handle("permission:get-scope", async () => {
    const { getExecutionScope } = await import("../host/executionScope");
    return { scope: getExecutionScope() };
  });
  ipcMain.handle("permission:set-scope", async (_e, args: { scope?: unknown }) => {
    const { setExecutionScope } = await import("../host/executionScope");
    return { scope: setExecutionScope(args?.scope) };
  });

  void import("./channelRouter").then(async ({ registerIpcChannel }) => {
    const { ProxyChannel } = await import("../../../src/ninide/base/parts/ipc/common/ipc");
    registerIpcChannel(
      "permission",
      ProxyChannel.fromService({
        async getScope() {
          const { getExecutionScope } = await import("../host/executionScope");
          return { scope: getExecutionScope() };
        },
        async setScope(arg: { scope?: unknown } | unknown) {
          const { setExecutionScope } = await import("../host/executionScope");
          const raw =
            arg && typeof arg === "object" && "scope" in arg
              ? (arg as { scope?: unknown }).scope
              : arg;
          return { scope: setExecutionScope(raw) };
        },
      }),
    );
  });
}
