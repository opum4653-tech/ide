/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { HarnessPlugin } from "@app/pluginHost";
import type {
  DeepSeekConnectionAuthority,
  DeepSeekConnectionDispatchContext,
  DeepSeekConnectionHandler,
  DeepSeekConnectionHandlerOptions,
  DeepSeekNinsorAgentRuntime,
  DeepSeekNinsorToolHooks,
  DeepSeekToolDecision,
  DeepSeekToolExecution,
  DeepSeekTypertRegistryChange,
} from "./deepseekTypes";
import { DeepSeekHostConnectionService } from "./deepseekConnection";
import { DeepSeekTypertService } from "./deepseekTypert";
import { DeepSeekAgentService } from "./deepseekAgentFactory";
import { DeepSeekHarnessSession, DeepSeekSessionPreparation, DeepSeekSessionService } from "./deepseekSessionModel";
import { DeepSeekPersistenceService } from "./deepseekPersistence";
import {
  SessionQueryError,
  type SessionQueryErrorCode,
  type SessionQueryEventTrace,
  type SessionQueryEventWindow,
  type SessionQueryLineageNode,
  type SessionQueryLineageTrace,
  type SessionQuerySurfaceSnapshot,
} from "./deepseekQueryHelpers";
import { DeepSeekSessionQueryService } from "./deepseekSessionQuery";
import {
  DeepSeekWorkspaceRegistryService,
  workspaceId,
  WorkspaceInvalidPathError,
  WorkspaceMoveInvalidError,
  WorkspaceNameConflictError,
  WorkspaceOrderInvalidError,
  WorkspaceTitleInvalidError,
  WorkspaceUnknownSessionError,
  type DeepSeekWorkspace,
  type DeepSeekWorkspaceId,
} from "./deepseekWorkspaceRegistry";

export type {
  DeepSeekConnectionAuthority,
  DeepSeekConnectionDispatchContext,
  DeepSeekConnectionHandler,
  DeepSeekConnectionHandlerOptions,
  DeepSeekNinsorAgentRuntime,
  DeepSeekNinsorToolHooks,
  DeepSeekToolDecision,
  DeepSeekToolExecution,
  DeepSeekTypertRegistryChange,
  DeepSeekWorkspace,
  DeepSeekWorkspaceId,
  SessionQueryErrorCode,
  SessionQueryEventTrace,
  SessionQueryEventWindow,
  SessionQueryLineageNode,
  SessionQueryLineageTrace,
  SessionQuerySurfaceSnapshot,
};

export {
  DeepSeekAgentService,
  DeepSeekHarnessSession,
  DeepSeekHostConnectionService,
  DeepSeekPersistenceService,
  DeepSeekSessionPreparation,
  DeepSeekSessionQueryService,
  DeepSeekSessionService,
  DeepSeekTypertService,
  DeepSeekWorkspaceRegistryService,
  SessionQueryError,
  WorkspaceInvalidPathError,
  WorkspaceMoveInvalidError,
  WorkspaceNameConflictError,
  WorkspaceOrderInvalidError,
  WorkspaceTitleInvalidError,
  WorkspaceUnknownSessionError,
};

export const deepSeekRuntimeAliases: Record<string, unknown> = {
  "@deepseek-ai/dsh-session": {
    default: DeepSeekSessionService,
    Session: DeepSeekHarnessSession,
    SessionPreparation: DeepSeekSessionPreparation,
    SessionStore: DeepSeekSessionService,
  },
  "@deepseek-ai/dsh-agent": { default: DeepSeekAgentService, AgentRegistry: DeepSeekAgentService },
  "@deepseek-ai/dsh-typert-registry": { default: DeepSeekTypertService, TypertRegistry: DeepSeekTypertService },
  "@deepseek-ai/dsh-session-persistence-jsonl": { default: DeepSeekPersistenceService, SessionPersistence: DeepSeekPersistenceService },
  "@deepseek-ai/dsh-session-query": { default: DeepSeekSessionQueryService, SessionQueryEngine: DeepSeekSessionQueryService },
  "@deepseek-ai/dsh-session-query/invariant": { name: "session-query-invariant", inject: ["sessionQuery"], apply: () => undefined },
  "@deepseek-ai/dsh-workspace": {
    default: DeepSeekWorkspaceRegistryService,
    WorkspaceRegistry: DeepSeekWorkspaceRegistryService,
    WorkspaceId: workspaceId,
    WorkspaceUnknownSessionError,
    WorkspaceOrderInvalidError,
    WorkspaceMoveInvalidError,
    WorkspaceInvalidPathError,
    WorkspaceNameConflictError,
    WorkspaceTitleInvalidError,
  },
  "@deepseek-ai/dsh-client-connection": { default: DeepSeekHostConnectionService, HostConnectionService: DeepSeekHostConnectionService },
};

export function resolveDeepSeekRuntimeModule(specifier: string): unknown | undefined {
  return deepSeekRuntimeAliases[specifier];
}

export const deepSeekRuntimePlugins: Record<string, HarnessPlugin> = Object.fromEntries(
  Object.entries(deepSeekRuntimeAliases).map(([name, module]) => [name, module as HarnessPlugin]),
);
