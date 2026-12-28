/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { defaultAgentWorkspaceDir } from "../../../platform/agent/node/agent/agentPaths";
import {
  getStatusLineSnapshot,
  getStatusLineState,
  markStatusLineCommandApproved,
  updateStatusLine,
  type StatusLineInputPayload,
} from "../../../platform/agent/node/resources/statusLineService";
import {
  parseStatusLineConfig,
  resolveStatusLineConfig,
  saveStatusLineConfig,
  type StatusLineConfig,
} from "../../../platform/agent/node/resources/statusLineConfig";
import { requestHookPermission } from "../../../platform/agent/node/permissions/hookPermission";
import { emitRendererEvent } from "./agent/agentHostProxy";
import { wrapIpcHandler } from "./wrap";
import { optionalFiniteNumber, optionalString, recordValue, stringValue } from "./validation";

function optionalCwd(value: unknown): string | undefined {
  const cwd = optionalString(value, "cwd");
  return cwd && cwd.trim() ? cwd : undefined;
}

function toPayload(input: Record<string, unknown>): StatusLineInputPayload {
  const payload: StatusLineInputPayload = {};
  if (typeof input.session_id === "string") payload.sessionId = input.session_id;
  if (typeof input.sessionId === "string") payload.sessionId = input.sessionId;
  const cwd = optionalCwd(input.cwd);
  if (cwd) payload.cwd = cwd;
  if (typeof input.modelId === "string") payload.modelId = input.modelId;
  if (typeof input.modelDisplayName === "string") payload.modelDisplayName = input.modelDisplayName;
  if (typeof input.usedPercentage === "number" && Number.isFinite(input.usedPercentage)) payload.usedPercentage = input.usedPercentage;
  if (typeof input.costUsd === "number" && Number.isFinite(input.costUsd)) payload.costUsd = input.costUsd;
  if (typeof input.version === "string") payload.version = input.version;
  if (typeof input.outputStyle === "string") payload.outputStyle = input.outputStyle;
  return payload;
}

async function requestStatusLineApproval(cwd: string, command: string, sessionId?: string): Promise<boolean> {
  try {
    const decision = await requestHookPermission(
      "Run status line command",
      "A custom status line command runs in a shell and receives session data on stdin.",
      {
        sessionId: sessionId || "statusline",
        cwd,
        toolName: "statusLine",
        pattern: command,
        forceConfirm: true,
      },
    );
    return decision === "allow" || decision === "allow_session" || decision === "allow_always" || decision === true;
  } catch {
    return false;
  }
}

export function registerStatusLineIpc(): void {
  wrapIpcHandler("statusLine:get", async (_e, args: unknown) => {
    const input = args && typeof args === "object" ? recordValue(args, "statusLine:get payload") : {};
    const cwd = optionalCwd(input.cwd);
    return getStatusLineState(cwd);
  });

  wrapIpcHandler("statusLine:set", async (_e, args: unknown) => {
    const input = recordValue(args, "statusLine:set payload");
    const cwd = optionalCwd(input.cwd);
    const rawCommand = stringValue(input.command ?? "", "command").trim();
    let config: StatusLineConfig | undefined;
    if (rawCommand) {
      config = parseStatusLineConfig({
        type: "command",
        command: rawCommand,
        padding: input.padding === undefined ? undefined : optionalFiniteNumber(input.padding, "padding", 0, 0, 20),
        refreshInterval:
          input.refreshInterval === undefined || input.refreshInterval === null || input.refreshInterval === ""
            ? undefined
            : optionalFiniteNumber(input.refreshInterval, "refreshInterval", 0, 1, 3600),
      });
      if (!config) throw new Error("Status line command is invalid.");
    }
    const saved = await saveStatusLineConfig(config);
    if (saved) markStatusLineCommandApproved(cwd ?? defaultAgentWorkspaceDir(), saved.command);
    updateStatusLine(
      cwd ? { cwd } : {},
      async () => true,
      (snapshot) => emitRendererEvent("app://statusline-changed", snapshot),
      { debounceMs: 0 },
    );
    return { config: saved ?? null, ...getStatusLineSnapshot() };
  });

  wrapIpcHandler("statusLine:update", async (_e, args: unknown) => {
    const input = args && typeof args === "object" ? recordValue(args, "statusLine:update payload") : {};
    const payload = toPayload(input);
    updateStatusLine(
      payload,
      async (cwd, command) => requestStatusLineApproval(cwd, command, payload.sessionId),
      (snapshot) => emitRendererEvent("app://statusline-changed", snapshot),
    );
    const config = await resolveStatusLineConfig(payload.cwd);
    return {
      configured: Boolean(config),
      ...getStatusLineSnapshot(),
    };
  });
}
