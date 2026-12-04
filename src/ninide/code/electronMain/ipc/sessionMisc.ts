/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain } from "electron";

import { generateTraceId } from "@ninide/logging-shared";

import { hostReceived, hostDispatched, hostFailed } from "../host/core/agentHostLog";
import {
  absolutePath,
  optionalFiniteInteger,
  optionalString,
  recordValue,
  requiredBoolean,
  requiredString,
} from "./validation";
import type { AgentHostIpcDeps } from "./agentHostDeps";

function optionalStringArray(value: unknown, label: string): string[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) throw new Error(`${label} must be an array`);
  return value.map((item, idx) => requiredString(item, `${label}[${idx}]`));
}

function optionalKeepFiles(
  value: unknown,
): Array<{ filePath: string; toolCallIds?: string[] }> | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) throw new Error("files must be an array");
  return value.map((item, idx) => {
    const rec = recordValue(item, `files[${idx}]`);
    const filePath = requiredString(rec.filePath, `files[${idx}].filePath`);
    const toolCallIds = optionalStringArray(rec.toolCallIds, `files[${idx}].toolCallIds`);
    return toolCallIds ? { filePath, toolCallIds } : { filePath };
  });
}

export function registerSessionMiscIpc(deps: AgentHostIpcDeps): void {
  const { agentHost, casdoorAuth, ensureAgentHost } = deps;

  ipcMain.handle("agent:load-session", async (_e, args: { sessionId: string; cwd: string; traceId?: string }) => {
    await ensureAgentHost();
    const input = recordValue(args, "load session payload");
    casdoorAuth.assertAuthorized({ capability: "team.workspace" });
    const sessionId = requiredString(input.sessionId, "session id");
    const traceId = optionalString(input.traceId, "traceId") ?? generateTraceId();
    hostReceived("agent:load-session", traceId, sessionId);
    try {
      const result = await agentHost.loadSession(sessionId, input.cwd ? absolutePath(input.cwd, "cwd") : "", { traceId, sessionId });
      hostDispatched("agent:load-session", traceId, sessionId);
      return result;
    } catch (err) {
      hostFailed("agent:load-session", traceId, err);
      throw err;
    }
  });
  ipcMain.handle("agent:session-info", async (_e, args: { sessionId: string }) => {
    await ensureAgentHost();
    casdoorAuth.assertAuthorized({ capability: "team.workspace" });
    try {
      return agentHost.sessionInfo(requiredString(recordValue(args, "session info payload").sessionId, "session id"));
    } catch (error) {
      if (error instanceof Error && /^Pi session is not loaded:/u.test(error.message)) return null;
      throw error;
    }
  });
  ipcMain.handle("agent:session-messages", async (_e, args: { sessionId: string }) => {
    await ensureAgentHost();
    casdoorAuth.assertAuthorized({ capability: "team.workspace" });
    const input = recordValue(args, "session messages payload");
    return agentHost.readSessionEntries(requiredString(input.sessionId, "session id"));
  });
  ipcMain.handle("agent:session-usage", async (_e, args: { sessionId: string }) => {
    await ensureAgentHost();
    casdoorAuth.assertAuthorized({ capability: "team.workspace" });
    try {
      return agentHost.sessionUsage(requiredString(recordValue(args, "session usage payload").sessionId, "session id"));
    } catch (error) {
      if (error instanceof Error && /^Pi session is not loaded:/u.test(error.message)) return null;
      throw error;
    }
  });
  ipcMain.handle("agent:session-metadata-clear", async () => {
    await agentHost.clearSessionMetadata();
    return { ok: true };
  });
  ipcMain.handle("prompt_history", async (_e, args?: unknown) => {
    const input = args === undefined || args === null ? {} : recordValue(args, "prompt history payload");
     
    const { readPromptHistory } = await import("../host/piResources/memory");
    return readPromptHistory(optionalFiniteInteger(input.limit, "limit", 100, 1, 500));
  });
  ipcMain.handle("session_search", async (_e, args: { query: string; cwd?: string | null; limit?: number | null }) => {
    casdoorAuth.assertAuthorized({ capability: "team.workspace" });
    const input = recordValue(args, "session search payload");
    const query = requiredString(input.query, "query");
    const cwd = input.cwd === null || input.cwd === undefined ? undefined : absolutePath(input.cwd, "cwd");
    const limit = optionalFiniteInteger(input.limit, "limit", 50, 1, 200);

    const { ensureSessionsRootSynced } = await import("../host/hostModules/core/hostPaths");
    await ensureSessionsRootSynced();
    const { sessionSearchViaBridge } = await import("../host/bridges/agentSessionSearchBridge");
    const hostHits = await sessionSearchViaBridge(query, limit);
    if (hostHits.length > 0) {
      return hostHits.map((hit) => ({
        sessionId: hit.sessionId,
        ...(hit.title ? { title: hit.title } : {}),
        ...(hit.snippet ? { snippet: hit.snippet } : {}),
        ...(hit.rank !== undefined ? { rank: hit.rank } : {}),
        ...(hit.matchedAt ? { updatedAt: hit.matchedAt } : {}),
      }));
    }

    const { searchSessions } = await import("../host/piResources/memory");
    return searchSessions(query, cwd, limit);
  });
  ipcMain.handle("session_fork", async (_e, args: { sessionId: string; cwd?: string | null }) => {
    casdoorAuth.assertAuthorized({ capability: "team.workspace" });
    const input = recordValue(args, "session fork payload");
    const sessionId = requiredString(input.sessionId, "session id");
    const cwd = input.cwd === null || input.cwd === undefined ? undefined : absolutePath(input.cwd, "cwd");
    const { forkSession, forkSessionFromFile } = await import("../host/piResources/memory");
    try {
      const sessionFileResult = await agentHost.sessionFile(sessionId);
      return await forkSessionFromFile(sessionFileResult.path ?? "", cwd);
    } catch {
      return forkSession(sessionId, cwd);
    }
  });
  ipcMain.handle("rewind_points", async (_e, args: { sessionId: string }) => {
    const { rewindPoints } = await import("../host/piResources/memory");
    const sessionFileResult = await agentHost.sessionFile(requiredString(recordValue(args, "rewind points payload").sessionId, "session id"));

    if (!sessionFileResult.path) return [];
    return rewindPoints(sessionFileResult.path);
  });
  ipcMain.handle("rewind_execute", async (_e, args: { sessionId: string; targetPromptIndex: number; mode?: string; force?: boolean }) => {
    const input = recordValue(args, "rewind execute payload");
    if (input.force !== undefined) requiredBoolean(input.force, "force");
    return agentHost.rewindSession(
      requiredString(input.sessionId, "session id"),
      optionalFiniteInteger(input.targetPromptIndex, "targetPromptIndex", -1, 0, 100000),
      input.mode === undefined ? undefined : requiredString(input.mode, "rewind mode"),
    );
  });
  ipcMain.handle("session:file-decisions", async (_e, args: { sessionId: string; cwd?: string }) => {
    const input = recordValue(args, "session file decisions payload");
    const sessionId = requiredString(input.sessionId, "session id");
    const cwd = input.cwd === undefined || input.cwd === null ? undefined : requiredString(input.cwd, "cwd");
    return agentHost.listFileDecisions(sessionId, cwd);
  });
  ipcMain.handle("session:keep-file", async (
    _e,
    args: {
      sessionId: string;
      filePath?: string;
      cwd?: string;
      toolCallIds?: string[];
      files?: Array<{ filePath: string; toolCallIds?: string[] }>;
    },
  ) => {
    const input = recordValue(args, "session keep file payload");
    const sessionId = requiredString(input.sessionId, "session id");
    const filePath = input.filePath === undefined || input.filePath === null ? undefined : requiredString(input.filePath, "filePath");
    const cwd = input.cwd === undefined || input.cwd === null ? undefined : requiredString(input.cwd, "cwd");
    const toolCallIds = optionalStringArray(input.toolCallIds, "toolCallIds");
    const files = optionalKeepFiles(input.files);
    return agentHost.acceptFiles(sessionId, filePath, {
      ...(cwd ? { cwd } : {}),
      ...(toolCallIds ? { toolCallIds } : {}),
      ...(files ? { files } : {}),
    });
  });
  ipcMain.handle("session:undo-file", async (
    _e,
    args: { sessionId: string; filePath: string; cwd?: string; toolCallIds?: string[] },
  ) => {
    const input = recordValue(args, "session undo file payload");
    const sessionId = requiredString(input.sessionId, "session id");
    const filePath = requiredString(input.filePath, "filePath");
    const cwd = input.cwd === undefined || input.cwd === null ? undefined : requiredString(input.cwd, "cwd");
    const toolCallIds = optionalStringArray(input.toolCallIds, "toolCallIds");
    return agentHost.restoreSingleFile(sessionId, filePath, {
      ...(cwd ? { cwd } : {}),
      ...(toolCallIds ? { toolCallIds } : {}),
    });
  });
}
