/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Context } from "@app/cordis";
import type { ModelRuntime, ToolDefinition } from "@earendil-works/pi-coding-agent";
import type { AgentHostState } from "../../../../platform/agent/node/host/core/stateShape";
import type { TeamRunner } from "@app/teamTeam";
import type { HarnessSubagentEntry } from "../../../../platform/agent/node/subagents/common/types";
import { createTerminalService, type TerminalRuntime } from "../../deepseek/terminalRuntime";
import { SandboxPolicyService, SandboxRuntime, SubprocessRuntime } from "../../deepseek/subprocessRuntime";
import { DefaultHookShellRunner } from "../core/agentHooks";
import { readPersistedSessionEntries as readPersistedSessionEntriesImpl } from "../sessions/sessionStore";
import {
  listPersistedSessionHeaders as readPersistedSessionHeadersImpl,
  listPersistedSessionInfos as listPersistedSessionInfosImpl,
  readPersistedSessionHeader as readPersistedSessionHeaderImpl,
  readPersistedSessionRaw as readPersistedSessionRawImpl,
  readPersistedSessionRevision as readPersistedSessionRevisionImpl,
  appendPersistedSessionEntries as appendPersistedSessionEntriesImpl,
  appendPersistedSessionEntry as appendPersistedSessionEntryImpl,
  appendLifecycleSessionEntry as appendLifecycleSessionEntryImpl,
  createPersistedSession as createPersistedSessionImpl,
} from "../sessions/sessionStore";
import {
  reserveDeepSeekAgent,
  reserveDeepSeekPreparation,
  createDeepSeekAgent,
  resumeDeepSeekAgent,
} from "../providers/deepseek/agentRuntime";
import { sessionInfo, sessionUsage } from "../sessions/sessionStore";
import { captureFileSnapshot } from "../sessions/rewindSnapshot";
import { listWorkspaces } from "../permissions/workbenchScope";
import { runMcpAuthorization } from "../plugins/mcpRuntime";
import * as ninsorAgentResources from "../ninsorAgent/ninsorAgentResources";

export interface WireContextServicesDeps {
   
  cwd: string;
   
  state: AgentHostState;
  context: Context;
   
  modelRuntime: ModelRuntime;
  ninsorAgentRuntime: AgentHostState["session"] extends never ? never : unknown;
  ninsorAgentSession: unknown;
   
  jobs: {
    register: (job: { id: string; sessionId?: string; [k: string]: unknown }) => () => void;
    update: (id: string, patch: Record<string, unknown>) => void;
    list: (sessionId?: string) => unknown[];
    get: (id: string) => unknown;
  };
   
  prompt: (text: string, options?: { traceId?: string; sessionId?: string }) => Promise<unknown>;
  steer: (...args: unknown[]) => Promise<unknown>;
  followUp: (...args: unknown[]) => Promise<unknown>;
  abort: (options?: { traceId?: string; sessionId?: string }) => Promise<unknown>;
  getModel: () => unknown;
  setModel: (...args: unknown[]) => Promise<unknown>;
  newSession: (...args: unknown[]) => Promise<unknown>;
  loadSession: (...args: unknown[]) => Promise<unknown>;
  listSessions: (...args: unknown[]) => Promise<unknown>;
   
  listAllNinsorSessions: () => Promise<unknown[]>;
  listPersistedSessionHeadersImpl: () => unknown[];
   
  appendPersistedSessionEntriesImpl: (...args: unknown[]) => Promise<unknown>;
  appendLifecycleSessionEntryImpl: (...args: unknown[]) => Promise<unknown>;
   
  reserveDeepSeekPreparation: (...args: unknown[]) => Promise<unknown>;
  reserveDeepSeekAgent: (...args: unknown[]) => Promise<unknown>;
  createDeepSeekAgent: (...args: unknown[]) => Promise<unknown>;
  resumeDeepSeekAgent: (...args: unknown[]) => Promise<unknown>;
   
  createTeamRunner: (modelRuntime: ModelRuntime, cwd: string, getModel: () => unknown) => TeamRunner;
  appCorePlugin: { collaborationRuntimeBridge: () => unknown };
   
  listSubagentChildren: (parentSessionId: string) => Promise<HarnessSubagentEntry[]>;
}

export function wireContextServices(deps: WireContextServicesDeps): void {
  const { context, state, cwd, modelRuntime, ninsorAgentRuntime, ninsorAgentSession, jobs } = deps;

  context.provide("jobs", jobs);

  context.provide("eventLog", {
    list: (query?: { sessionId?: string; sinceSequence?: number; limit?: number }) => state.sessionEventLog?.snapshot(query) ?? [],
    lastSequence: () => state.sessionEventLog?.lastSequence() ?? state.eventSequence,
  });
  context.provide("agentHost", {
    getSessionId: () => state.session?.sessionId,
    prompt: deps.prompt,
    steer: deps.steer,
    followUp: deps.followUp,
    abort: deps.abort,
    getModel: deps.getModel,
    setModel: deps.setModel,
    newSession: deps.newSession,
    loadSession: deps.loadSession,
    listSessions: deps.listSessions,
    listAllSessions: deps.listAllNinsorSessions,
    listSessionInfos: listPersistedSessionInfosImpl,
    listSessionHeaders: deps.listPersistedSessionHeadersImpl,
    readSessionHeader: readPersistedSessionHeaderImpl,
    readSessionEntries: async (sessionId: string) => {
      const active = state.resolveSession?.(sessionId) ?? (state.session?.sessionId === sessionId ? state.session : null);
      if (active) return active.sessionManager.getEntries();
      return readPersistedSessionEntriesImpl(sessionId);
    },
    readSessionRaw: readPersistedSessionRawImpl,
    readSessionRevision: readPersistedSessionRevisionImpl,
    appendSessionEntries: deps.appendPersistedSessionEntriesImpl,
    reservePreparation: deps.reserveDeepSeekPreparation,
    appendSessionEntry: appendPersistedSessionEntryImpl,
    appendLifecycleEntry: deps.appendLifecycleSessionEntryImpl,
    createPersistedSession: createPersistedSessionImpl,
    reserveAgent: deps.reserveDeepSeekAgent,
    createAgent: deps.createDeepSeekAgent,
    resumeAgent: deps.resumeDeepSeekAgent,
    listWorkspaces,
    sessionInfo,
    sessionUsage,
    jobs,
  });

  context.provide("pi", ninsorAgentRuntime);
  context.provide("ninsorAgentAgent", ninsorAgentRuntime);
  context.provide("ninsorAgentSession", ninsorAgentSession);
  const terminalRuntime: TerminalRuntime = createTerminalService();
  state.terminalRuntime = terminalRuntime;
  context.provide("terminals", terminalRuntime);
  const subprocessRuntime = new SubprocessRuntime();
  const sandboxPolicy = new SandboxPolicyService({ workspaceRoot: cwd });
  const sandboxRuntime = new SandboxRuntime(sandboxPolicy);
  state.subprocessRuntime = subprocessRuntime;
  context.provide("subprocess", subprocessRuntime);
  context.provide("sandboxPolicy", sandboxPolicy);
  context.provide("sandbox", sandboxRuntime);

  context.provide("modelRuntime", state.modelRuntime);

  context.provide("hookShell", new DefaultHookShellRunner());

  context.provide("toolRegistry", state.toolRegistry);
  context.provide("mcpResources", {
    getCwd: () => state.cwd,
    readConfig: (requestedCwd?: string | null) => ninsorAgentResources.mcpConfigRead(requestedCwd ?? state.cwd),
    readCredential: (serverName: string, requestedCwd?: string | null) => ninsorAgentResources.mcpAuthCredential(serverName, requestedCwd ?? state.cwd),
    saveCredential: (serverName: string, credential: { accessToken: string; refreshToken?: string; tokenType?: string; expiresAt?: string }) => ninsorAgentResources.mcpAuthStoreCredential(serverName, {
      ...credential,
      ...(credential.expiresAt ? { expiresIn: Math.max(0, Math.floor((Date.parse(credential.expiresAt) - Date.now()) / 1000)) } : {}),
    }),
    authorize: (serverName: string, signal?: AbortSignal) => runMcpAuthorization(state, serverName, signal),
  });
  context.provide("ninsorAgentResources", {
    getCwd: () => state.cwd,
    listSkills: (requestedCwd?: string | null) => ninsorAgentResources.listSkills(requestedCwd ?? state.cwd),
    readSkill: (name: string, requestedCwd?: string | null) => ninsorAgentResources.readSkill(name, requestedCwd ?? state.cwd),
    listAgentPresets: (requestedCwd?: string | null) => ninsorAgentResources.listAgentPresets(requestedCwd ?? state.cwd),
    readAgentPreset: (id: string, requestedCwd?: string | null) => ninsorAgentResources.readAgentPreset(id, requestedCwd ?? state.cwd),
    readAgentPresetDefaults: () => ninsorAgentResources.readAgentPresetDefaults(),
    writeAgentPresetDefault: (id?: string) => ninsorAgentResources.writeAgentPresetDefault(id),
  });
  context.provide("teamRunner", deps.createTeamRunner(modelRuntime, cwd, () => state.model));
  context.provide("collaborationRuntimeBridge", deps.appCorePlugin.collaborationRuntimeBridge());
  context.provide("rewind", {
    captureBeforeMutation: (sessionId: string, toolCallId: string, toolName: string, args: unknown) =>
      captureFileSnapshot(state, sessionId, toolCallId, toolName, args),
  });
}
