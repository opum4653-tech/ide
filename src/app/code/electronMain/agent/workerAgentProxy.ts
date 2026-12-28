/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { LRUCache } from "lru-cache";
import type { AgentHostFacade } from "../../../platform/agent/node/agent/buildAgentFacade";
import type { AgentWorkerClient } from "./workerClient";

function buildContextProxy(client: AgentWorkerClient) {
  const callCtx = (key: string, member: string, args: unknown[]) =>
    client.callWorker("__contextCall", key, member, args);

  return {
    get(key: string): unknown {
      if (key === "workspaceRegistry") {
        return {
          get archivedSessionIds() {
            return client.getMirror().archivedSessionIds;
          },
        };
      }
      if (key === "agentHost") {
        return {
          appendLifecycleEntry: (sessionId: string, event: unknown) =>
            callCtx("agentHost", "appendLifecycleEntry", [sessionId, event]),
        };
      }
      if (key === "sessionQuery") {
        return {
          listEvents: (id: string) => callCtx("sessionQuery", "listEvents", [id]),
          readSurface: (id: string) => callCtx("sessionQuery", "readSurface", [id]),
          traceEvent: (req: unknown) => callCtx("sessionQuery", "traceEvent", [req]),
          readEvent: (req: unknown) => callCtx("sessionQuery", "readEvent", [req]),
        };
      }
      if (key === "eventLog") {
        return {
          list: (query?: unknown) => callCtx("eventLog", "list", [query]),
        };
      }
      if (key === "typert") {
        return new Proxy(
          {},
          {
            get(_t, prop) {
              if (typeof prop !== "string") return undefined;
              return (...args: unknown[]) => callCtx("typert", prop, args);
            },
          },
        );
      }
      if (key === "plan") {
        return {
          getPlan: (sid: string) => callCtx("plan", "getPlan", [sid]),
        };
      }
      return {
        promptContent: (parts: readonly unknown[], mode?: "queue" | "steer", opts?: unknown) =>
          callCtx(key, "promptContent", [parts, mode, opts]),
        setThinkingLevel: (level: string, sessionId?: string) =>
          callCtx(key, "setThinkingLevel", [level, sessionId]),
      };
    },
  };
}

export function createWorkerAgentHostProxy(client: AgentWorkerClient): AgentHostFacade & {
  brainInvoke: (method: string, args?: unknown[]) => Promise<unknown>;
  restorePromptSnapshots: (sessionId: string, promptId: string) => Promise<unknown>;
  completeScoped: (request: {
    role?: string;
    systemPrompt: string;
    userPrompt: string;
    maxTokens?: number;
    temperature?: number;
    feature?: string;
  }) => Promise<string>;
} {
  const ctxProxy = buildContextProxy(client);
  const pendingUiIds = new Set<string>();
  const resolvedUiIds = new LRUCache<string, true>({ max: 500 });
  const bufferedPluginEvents: Array<{
    sequence: number;
    sessionSequence?: number;
    sessionId?: string;
    payload: unknown;
    type: string;
  }> = [];

  client.onPluginEvent((ev) => {
    if (!ev || typeof ev !== "object") return;
    const rec = ev as {
      sequence?: unknown;
      sessionSequence?: unknown;
      sessionId?: unknown;
      type?: unknown;
      payload?: unknown;
    };
    if (typeof rec.sequence === "number" && typeof rec.type === "string") {
      const payloadSessionId =
        rec.payload && typeof rec.payload === "object"
          ? (rec.payload as { sessionId?: unknown }).sessionId
          : undefined;
      const sessionId =
        typeof rec.sessionId === "string" && rec.sessionId.length > 0
          ? rec.sessionId
          : typeof payloadSessionId === "string" && payloadSessionId.length > 0
            ? payloadSessionId
            : undefined;
      bufferedPluginEvents.push({
        sequence: rec.sequence,
        ...(typeof rec.sessionSequence === "number" ? { sessionSequence: rec.sessionSequence } : {}),
        ...(sessionId ? { sessionId } : {}),
        type: rec.type,
        payload: rec.payload,
      });
      if (bufferedPluginEvents.length > 500) {
        bufferedPluginEvents.splice(0, bufferedPluginEvents.length - 500);
      }
    }
    const payloadRec = rec.payload as { requestId?: unknown } | undefined;
    const reqId = typeof payloadRec?.requestId === "string" ? payloadRec.requestId : undefined;
    if (!reqId) return;
    if (rec.type === "session/permission" || rec.type === "session/question") {
      resolvedUiIds.delete(reqId);
      pendingUiIds.add(reqId);
    }
  });

  const syncOverrides: Record<string, unknown> = {
    isBusy: () => client.getMirror().busy,
    getCwd: () => client.getMirror().cwd || process.cwd(),
    getSession: (sessionId?: string) => {
      const m = client.getMirror();
      const s = m.session;
      if (sessionId === undefined) return s;
      if (s && s.sessionId === sessionId) return s;
      if (m.loadedSessionIds.includes(sessionId)) return { sessionId } as never;
      return null;
    },
    getSessionStats: () => client.getMirror().sessionStats,
    getModel: () => client.getMirror().model ?? undefined,
    getModelRuntime: () => null,
    getContext: () => ctxProxy,
    getAvailableThinkingLevels: () => client.getMirror().availableThinkingLevels,
    currentAgentPreset: () => client.getMirror().currentAgentPreset,
    mcpStatus: () => client.getMirror().mcpStatus,
    mcpCapabilityGovernance: () => client.getMirror().mcpCapabilityGovernance,
    listPlugins: () => client.getMirror().plugins,
    pluginSnapshot: () => client.getMirror().pluginSnapshot,
    pluginReadiness: () => client.getMirror().pluginReadiness,
    listCommands: () => client.getMirror().commands,
    listTools: () => client.getMirror().tools,
    pluginEvents: (query?: { sessionId?: string; sinceSequence?: number; limit?: number }) => {
      const since = query?.sinceSequence ?? 0;
      const sessionId = query?.sessionId;
      const limit = Math.max(1, Math.min(query?.limit ?? 200, 500));
      return bufferedPluginEvents
        .filter((e) => e.sequence > since && (!sessionId || e.sessionId === sessionId))
        .slice(-limit);
    },
    replayPluginEvents: (query?: { sessionId?: string; sinceSequence?: number; limit?: number }) =>
      client.callWorker("pluginEvents", query ?? {}),
    onEvent: (handler: (event: unknown) => void) => client.onEvent(handler),
    onPluginEvent: (handler: (event: unknown) => void) => client.onPluginEvent(handler),
    waitUntilReady: async () => {
      await client.ensureStarted();
      return client.callWorker("waitUntilReady");
    },
    resolveUiRequest: (requestId: string, value: unknown) => {
      const removedFromLocal = pendingUiIds.delete(requestId);
      const inMirror = client.getMirror().pendingUiRequestIds.includes(requestId);
      const known = (removedFromLocal || inMirror) && !resolvedUiIds.has(requestId);
      if (known) {
        resolvedUiIds.set(requestId, true);
      }
      void client.callWorker("resolveUiRequest", requestId, value).catch(() => undefined);
      return known;
    },
    brainInvoke: (method: string, args: unknown[] = []) =>
      client.callWorker("__brain", method, args),
    restorePromptSnapshots: (sessionId: string, promptId: string) =>
      client.callWorker("__restorePromptSnapshots", sessionId, promptId),
    completeScoped: (request: Record<string, unknown>) =>
      client.callWorker<string>("__completeScoped", request),
    bindCurrentSessionToTenant: () => client.callWorker("bindCurrentSessionToTenant"),
  };

  return new Proxy({} as AgentHostFacade, {
    get(_target, prop) {
      if (prop === "extensionsBound") {
        return () => (client.getMirror().extensionsBound ? Promise.resolve() : null);
      }
      if (
        typeof prop !== "string" ||
        prop === "then" ||
        prop === "catch" ||
        prop === "finally" ||
        prop === "toJSON" ||
        prop === "valueOf" ||
        prop === "inspect"
      ) {
        return undefined;
      }
      if (Object.prototype.hasOwnProperty.call(syncOverrides, prop)) {
        return syncOverrides[prop];
      }
      return (...args: unknown[]) => client.callWorker(prop, ...args);
    },
  }) as AgentHostFacade & {
    brainInvoke: (method: string, args?: unknown[]) => Promise<unknown>;
    restorePromptSnapshots: (sessionId: string, promptId: string) => Promise<unknown>;
    completeScoped: (request: {
      role?: string;
      systemPrompt: string;
      userPrompt: string;
      maxTokens?: number;
      temperature?: number;
      feature?: string;
    }) => Promise<string>;
  };
}
