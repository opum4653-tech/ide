/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { wrapIpcHandler } from "../wrap";
import { generateTraceId } from "@app/loggingShared";
import { slotManager } from "../../agent/slotManager";

import {
  hostDispatched,
  hostFailed,
  hostReceived,
} from "../../../../platform/agent/node/agent/agentLog";
import {
  absolutePath,
  optionalFiniteInteger,
  optionalString,
  recordValue,
  requiredBoolean,
  requiredString,
  resolvedCwd,
} from "../validation";
import { emitDomainChanged } from "../domainEvents";
import type { AgentHostIpcDeps } from "./agentHostDeps";

export function registerSessionsIpc(deps: AgentHostIpcDeps): void {
  const { agentHost, casdoorAuth, ensureAgentHost } = deps;

  wrapIpcHandler("sessions:list", async (_e, cwd: string) => {
    casdoorAuth.assertAuthorized({ capability: "team.workspace" });
    if (typeof cwd !== "string" || !cwd.trim()) {
      return [];
    }
    const activeProvider = slotManager.getActiveProvider();
    if (!activeProvider && slotManager.getSnapshot().status === "disabled") {
      return [];
    }
    if (activeProvider && !slotManager.hasBuiltinActive()) {
      return activeProvider.listSessions(absolutePath(cwd, "cwd"));
    }
    await ensureAgentHost();
    return agentHost.listSessions(absolutePath(cwd, "cwd"));
  });
  wrapIpcHandler("sessions:list-workspaces", async () => {
    casdoorAuth.assertAuthorized({ capability: "team.workspace" });
    if (!slotManager.hasActiveProvider() && slotManager.getSnapshot().status === "disabled") {
      return [];
    }
    await ensureAgentHost();
    return agentHost.listWorkspaces();
  });
  wrapIpcHandler("sessions:rename", async (_e, args: unknown) => {
    casdoorAuth.assertAuthorized({ capability: "team.workspace" });
    await ensureAgentHost();
    const input = recordValue(args, "sessions:rename payload");
    await agentHost.renameSession(
      requiredString(input.sessionId, "sessionId"),
      requiredString(input.title, "title"),
      resolvedCwd(input, () => agentHost.getCwd()),
    );
    emitDomainChanged("sessions");
    return { ok: true };
  });
  wrapIpcHandler("sessions:delete", async (_e, args: unknown) => {
    casdoorAuth.assertAuthorized({ capability: "team.workspace" });
    await ensureAgentHost();
    const input = recordValue(args, "session delete payload");
    const result = await agentHost.deleteSession(requiredString(input.sessionId, "sessionId"), resolvedCwd(input, () => agentHost.getCwd()));
    emitDomainChanged("sessions");
    return result;
  });
  wrapIpcHandler("sessions:set-pinned", async (_e, args: { id: string; pinned: boolean }) => {
    casdoorAuth.assertAuthorized({ capability: "team.workspace" });
    await ensureAgentHost();
    const input = recordValue(args, "session pin payload");
    const result = await agentHost.setSessionPinned(requiredString(input.id, "session id"), requiredBoolean(input.pinned, "pinned"));
    emitDomainChanged("sessions");
    return result;
  });
  wrapIpcHandler("sessions:set-archived", async (_e, args: { id: string; archived: boolean }) => {
    casdoorAuth.assertAuthorized({ capability: "team.workspace" });
    await ensureAgentHost();
    const input = recordValue(args, "session archive payload");
    const result = await agentHost.setSessionArchived(requiredString(input.id, "session id"), requiredBoolean(input.archived, "archived"));
    emitDomainChanged("sessions");
    return result;
  });
   
  wrapIpcHandler("sessions:set-all-archived", async (_e, args: { archived: boolean }) => {
    casdoorAuth.assertAuthorized({ capability: "team.workspace" });
    await ensureAgentHost();
    const input = recordValue(args, "bulk archive payload");
    const result = await agentHost.setAllArchived(requiredBoolean(input.archived, "archived"));
    emitDomainChanged("sessions");
    return result;
  });
  wrapIpcHandler("sessions:set-expert", async (_e, args: { id: string; expertId?: string; expertName?: string; avatarLocal?: string }) => {
    casdoorAuth.assertAuthorized({ capability: "team.workspace" });
    await ensureAgentHost();
    const input = recordValue(args, "session expert payload");
    const id = requiredString(input.id, "session id");
    const binding = input.expertId && input.expertName
      ? {
          expertId: requiredString(input.expertId, "expert id"),
          expertName: requiredString(input.expertName, "expert name"),
          avatarLocal: optionalString(input.avatarLocal, "avatarLocal"),
        }
      : null;
    const result = await agentHost.setSessionExpert(id, binding);
    emitDomainChanged("sessions");
    return result;
  });

  wrapIpcHandler("agent:workspace-search", async (_e, input: { query: string; cwd: string; limit?: number; kinds?: Array<"file" | "folder" | "symbol">; traceId?: string }) => {
    const payload = recordValue(input, "agent:workspace-search payload");
    const traceId = optionalString(payload.traceId, "traceId") ?? generateTraceId();
    const cwd = absolutePath(payload.cwd, "cwd");
    hostReceived("agent:workspace-search", traceId);
    try {
      const { workspaceSearch } = await import("../../../../platform/agent/node/resources/workspaceSearch");
      const kinds = Array.isArray(payload.kinds)
        ? (payload.kinds.filter((k): k is "file" | "folder" | "symbol" => k === "file" || k === "folder" || k === "symbol"))
        : undefined;
      const result = await workspaceSearch(requiredString(payload.query, "query"), {
        cwd,
        limit: optionalFiniteInteger(payload.limit, "limit", 30, 1, 100),
        kinds,
      });
      hostDispatched("agent:workspace-search", traceId);
      return { hits: result.hits, duration_ms: result.duration_ms, source: result.source };
    } catch (err) {
      hostFailed("agent:workspace-search", traceId, err);
      throw err;
    }
  });
}
