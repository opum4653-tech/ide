/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Context } from "@app/cordis";
import type { Model } from "@earendil-works/pi-ai";

export type NinsorAgentRuntime = {
  getSession: () => NinsorAgentSession | null;
  getModel: () => Model<any> | undefined;
  prompt: (text: string) => Promise<void>;
  abort: () => Promise<void>;
  setModel: (modelId: string) => Promise<void>;
  onEvent: (handler: (event: unknown) => void) => () => void;
};

export type DeepSeekTypertRegistryChange = {
  kind: "local" | "remote" | "lookup" | "host-context" | "client-context" | "package" | "transaction";
  key: string;
  operation: "added" | "removed" | "changed";
  package?: string;
  face?: "host";
  endpoints?: string[];
  schemas?: string[];
  packages?: string[];
  revision: number;
};

export type DeepSeekLookupDefinition = {
  key: string;
  parameter: string;
  wire: string;
  hostTypeSymbol: string;
  wireTypeSymbol: string;
};

export type DeepSeekLookupProvider = Omit<DeepSeekLookupDefinition, "key"> & {
  resolve: (value: unknown) => unknown | Promise<unknown>;
};

export type DeepSeekHostContextProvider = {
  wire: string;
  wireTypeSymbol: string;
  resolve: (value: unknown) => Context | undefined | Promise<Context | undefined>;
};

export type AgentHostRuntime = {
  getSessionId?: () => string | undefined;
  prompt: (text: string) => Promise<void>;
  steer?: (text: string) => Promise<void>;
  followUp?: (text: string) => Promise<void>;
  abort: () => Promise<void>;
  newSession?: (cwd: string) => Promise<{ sessionId?: string; sessionFile?: string; cwd: string }>;
  loadSession?: (sessionId: string, cwd: string) => Promise<void>;
  listSessions?: (cwd: string) => Promise<unknown[]>;
  listAllSessions?: () => Promise<unknown[]>;
  listSessionInfos?: () => Promise<Array<{
    id: string;
    cwd?: string;
    title?: string;
    name?: string;
    timestamp?: string;
    parentSessionId?: string;
    path?: string;
    created?: string;
    modified?: string;
    createdAt?: number;
    messageCount?: number;
    firstMessage?: string;
    allMessagesText?: string;
  }>>;
  listSessionHeaders?: () => Promise<Array<{ id: string; cwd?: string; title?: string; name?: string; parentSessionId?: string; createdAt?: number; created?: string; timestamp?: string }>>;
  readSessionHeader?: (sessionId: string) => Promise<{ id?: string; cwd?: string; title?: string; name?: string; timestamp?: string; parentSessionId?: string }>;
  readSessionEntries?: (sessionId: string) => Promise<unknown[]>;
  readSessionRaw?: (sessionId: string) => Promise<{ path: string; content: string; header: Record<string, unknown> } | undefined>;
  readSessionRevision?: (sessionId: string) => Promise<{ path: string; revision: string; entryCount: number } | undefined>;
  appendSessionEntry?: (sessionId: string, customType: string, data: unknown) => Promise<string>;
  appendSessionEntries?: (sessionId: string, entries: Array<{ customType: string; data: unknown }>, options?: { expectedRevision?: number; expectedSourceRevision?: string; allowPreparation?: boolean }) => Promise<{ entryIds: string[]; sourceRevision: string; entryCount: number }>;
  createPersistedSession?: (meta: { id: string; cwd?: string; parentSession?: string }) => Promise<{ sessionId: string; sessionFile?: string; cwd: string }>;
  reserveAgent?: (sessionId: string, operation: "create" | "resume") => Promise<{ token: string; heartbeatMs?: number; renew?: () => Promise<void> | void; release: () => Promise<void> | void }>;
  reservePreparation?: (sessionId: string) => Promise<{ token: string; heartbeatMs?: number; renew?: () => Promise<void> | void; release: () => Promise<void> | void }>;
  listWorkspaces?: () => Promise<unknown[]>;
  sessionInfo?: (sessionId: string) => unknown;
  sessionUsage?: (sessionId: string) => unknown;
  setModel?: (modelId: string) => Promise<void>;
  createAgent?: (options: {
    sessionId: string;
    cwd?: string;
    parentSession?: string;
    provider?: string;
    model?: string;
    maxTokens?: number;
    seed?: readonly unknown[];
    toolHooks?: DeepSeekNinsorToolHooks;
    signal?: AbortSignal;
  }) => Promise<DeepSeekNinsorAgentRuntime>;
  resumeAgent?: (options: {
    sessionId: string;
    provider?: string;
    model?: string;
    maxTokens?: number;
    toolHooks?: DeepSeekNinsorToolHooks;
    signal?: AbortSignal;
  }) => Promise<DeepSeekNinsorAgentRuntime>;
};

export const DEEPSEEK_REPAIR_CUSTOM_TYPE = "deepseek/session-repair";

export type DeepSeekRepairMarker = {
  version: 1;
  operation: "begin" | "commit";
  repairId: string;
  sourceRevision?: string;
  entryCount: number;
  createdAt: number;
};

export type DeepSeekToolExecution = {
  agent: unknown;
  toolCallId: string;
  toolName: string;
  args: unknown;
  signal: AbortSignal | undefined;
};

export type DeepSeekToolDecision = { kind: "allow" } | { kind: "reject"; message?: string };

export type DeepSeekNinsorToolHooks = {
  preExecute?: (execution: DeepSeekToolExecution) => Promise<DeepSeekToolDecision>;
  execute?: (execution: DeepSeekToolExecution, next: () => Promise<unknown>) => Promise<unknown>;
  postExecute?: (execution: DeepSeekToolExecution, result: unknown) => Promise<unknown>;
  result?: (execution: DeepSeekToolExecution, result: unknown) => Promise<void> | void;
};

export type DeepSeekNinsorAgentRuntime = {
  sessionId: string;
  cwd?: string;
  modelId?: string;
  setModel?: (provider: string, model: string) => Promise<void>;
  setToolAgent?: (agent: unknown) => void;
  setToolHooks?: (hooks: DeepSeekNinsorToolHooks | undefined) => void;
  messages: unknown[];
  isStreaming: boolean;
  prompt: (text: string) => Promise<void>;
  steer: (text: string) => Promise<void>;
  followUp: (text: string) => Promise<void>;
  inject: (text: string) => Promise<void>;
  abort: () => Promise<void>;
  waitForIdle: () => Promise<void>;
  subscribe: (listener: (event: unknown) => void) => () => void;
  getEntries?: () => readonly unknown[];
  appendCustomEntry?: (customType: string, data?: unknown) => string;
  dispose: () => Promise<void>;
};

export type WorkspaceAuthorizationSnapshot = {
  workspaceId: string;
  revision: number;
  sessionIds: readonly string[];
};

export type NinsorAgentSession = {
  sessionId: string;
  cwd?: string;
  model?: Model<any>;
  messages: unknown[];
  isStreaming?: boolean;
  getAllTools?: () => Array<{ name: string; description?: string; parameters?: unknown }>;
  prompt: (text: string) => Promise<void>;
  steer: (text: string) => Promise<void>;
  followUp: (text: string) => Promise<void>;
  abort: () => Promise<void>;
  subscribe: (listener: (event: unknown) => void) => () => void;
};

export type RuntimeContext = Context & {
  get(name: string): any;
};

export type DeepSeekConnectionAuthority = "trusted-host" | "loopback";

export type DeepSeekConnectionDispatchContext = {
  authority: DeepSeekConnectionAuthority;
  caller?: string;
};

export type DeepSeekConnectionHandler = (
  endpoint: string,
  payload: unknown,
  signal: AbortSignal,
) => Promise<unknown>;

export type DeepSeekConnectionHandlerOptions = {
  authority: DeepSeekConnectionAuthority;
};

export type DeepSeekConnectionRoute = {
  channel: string;
  match: (endpoint: string) => boolean;
  handler: DeepSeekConnectionHandler;
  options: DeepSeekConnectionHandlerOptions;
};

export type SessionFacade = {
  id: string;
  sessionId: string;
  cwd?: string;
  messages: unknown[];
  prompt: (text: string) => Promise<void>;
  steer: (text: string) => Promise<void>;
  followUp: (text: string) => Promise<void>;
  abort: () => Promise<void>;
  subscribe: (listener: (event: unknown) => void) => () => void;
};

export type DeepSeekInboxTarget = "next-turn" | "next-step";

export type DeepSeekInboxMessage = {
  id: string;
  role: "user";
  content: [{ type: "text"; text: string }];
  timestamp: number;
  [key: string]: unknown;
};

export type DeepSeekAgentEventEntry = {
  type: "custom";
  customType?: "deepseek/agent-event";
  data?: {
    version?: number;
    type?: string;
    data?: unknown;
  };
};

export type DeepSeekAgentRequestEntry = {
  type: "custom";
  customType?: "deepseek/agent-request";
  data?: {
    version?: number;
    provider?: unknown;
    model?: unknown;
    maxTokens?: unknown;
    maxRetries?: unknown;
  };
};

export type DeepSeekAgentSetupEntry = {
  type: "custom";
  customType?: "deepseek/agent-setup";
  data?: {
    version?: number;
    operation?: "begin" | "commit" | "rollback";
    revision?: unknown;
    lifecycleSource?: "startup" | "resume";
    reason?: unknown;
    recoveredRevision?: unknown;
  };
};

export type DeepSeekAgentRequestErrorEntry = {
  type: "custom";
  customType?: "deepseek/agent-request-error";
  data?: {
    version?: number;
    turn?: unknown;
    step?: unknown;
    attempt?: unknown;
    failure?: unknown;
    action?: unknown;
  };
};

export type DeepSeekInboxEntry = {
  type: "deepseek/agent-inbox";
  data?: {
    version?: number;
    operation?: "append" | "prepend" | "replace" | "remove" | "clear" | "claim";
    target?: DeepSeekInboxTarget;
    start?: number;
    message?: DeepSeekInboxMessage;
    messageId?: string;
    replacement?: DeepSeekInboxMessage;
    claimedIds?: string[];
  };
};

export type DeepSeekAgentOptions = {
  provider?: string;
  model?: string;
  maxTokens?: number;
  maxRetries?: number;
};

export type DeepSeekAgentSetup = (context: Context) => void | (() => void) | Promise<void | (() => void)>;

export type DeepSeekAgentCreateOptions = {
  sessionId: string;
  meta?: {
    cwd?: string;
    parentSession?: string;
    seedLength?: number;
    origin?: "subagent";
    delegationDepth?: number;
    agentPreset?: string;
  };
  seed?: readonly unknown[];
  agentOptions?: DeepSeekAgentOptions;
  signal?: AbortSignal;
  setup?: DeepSeekAgentSetup;
};

export type DeepSeekAgentResumeOptions = {
  resumeSessionId: string;
  agentOptions?: DeepSeekAgentOptions;
  signal?: AbortSignal;
  setup?: DeepSeekAgentSetup;
};

export type DeepSeekAgentView = SessionFacade & {
  id: string;
  options: DeepSeekAgentOptions;
  readonly modelId?: string;
  session: SessionFacade;
  inbox: {
    readonly nextTurn: readonly DeepSeekInboxMessage[];
    readonly nextStep: readonly DeepSeekInboxMessage[];
    readonly hasPending: boolean;
    clear: () => void;
    append: (target: DeepSeekInboxTarget, message: DeepSeekInboxMessage) => void;
    prepend: (target: DeepSeekInboxTarget, message: DeepSeekInboxMessage) => void;
    replace: (messageId: string, message: DeepSeekInboxMessage) => boolean;
    remove: (messageId: string) => boolean;
  };
  readonly status: "idle" | "running";
  readonly ctx: Context;
  cancel: (cause?: unknown) => void;
  whenIdle: () => Promise<void>;
  runMaintenance: <T>(task: (signal: AbortSignal) => Promise<T>) => Promise<T>;
  send: (message: unknown, target: "next-turn" | "next-step", wakeup: boolean) => void;
  followup: (message: unknown) => void;
  inject: (message: unknown) => void;
};

export type DeepSeekAgentHandle = {
  agent: DeepSeekAgentView;
  dispose: () => Promise<void>;
};

export type DeepSeekAgentFactory = {
  createAgent: (ownerCtx: Context, options: DeepSeekAgentCreateOptions) => Promise<DeepSeekAgentHandle>;
  resume: (ownerCtx: Context, options: DeepSeekAgentResumeOptions) => Promise<DeepSeekAgentHandle>;
  dispose: () => Promise<void>;
};
