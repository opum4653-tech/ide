/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type WorkerBridgeOp =
  | "browserAction"
  | "browserStatus"
  | "browserBeginRun"
  | "browserFinishRun"
  | "browserValidateUrl"
  | "browserCollectTelemetry"
  | "casdoorResource"
  | "casdoorAuthorize"
  | "openExternal"
  | "appRelaunch"
  | "quitConfirm";

export interface WorkerMirrorSession {
  sessionId?: string;
  sessionFile?: string;
  cwd?: string;
  isStreaming?: boolean;
  thinkingLevel?: string;
  autoCompactionEnabled?: boolean;
  autoRetryEnabled?: boolean;
  steeringMode?: string;
  followUpMode?: string;
  messages?: unknown[];
}

export interface WorkerMirrorModel {
  provider: string;
  id: string;
  name?: string;
  reasoning?: boolean;
  contextWindow?: number;
  maxTokens?: number;
  api?: string;
  baseUrl?: string;
}

export interface WorkerStateMirror {
  cwd: string;
  initialized: boolean;
  busy: boolean;
  extensionsBound: boolean;
  session: WorkerMirrorSession | null;
  model: WorkerMirrorModel | null;
  availableThinkingLevels: string[];
  currentAgentPreset: string | null;
  mcpStatus: unknown[];
  mcpCapabilityGovernance: unknown;
  plugins: unknown[];
  pluginSnapshot: unknown;
  pluginReadiness: unknown;
  commands: unknown[];
  tools: unknown[];
  archivedSessionIds: string[];
  loadedSessionIds: string[];
  pendingUiRequestIds: string[];
  authStatus: unknown;
  sessionStats: {
    totalMessages: number;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
  };
}

export type MainToWorkerMessage =
  | { kind: "invoke"; id: string; method: string; args: unknown[] }
  | { kind: "bridgeResolve"; id: string; ok: boolean; value?: unknown; error?: string }
  | { kind: "casdoorSync"; status: unknown; accessToken: string | null }
  | { kind: "runtimeConfigSync"; config: unknown }
  | { kind: "editorContextSync"; context: unknown }
  | { kind: "shutdown" };

export type WorkerToMainMessage =
  | { kind: "ready"; state: WorkerStateMirror }
  | {
      kind: "resolve";
      id: string;
      ok: boolean;
      value?: unknown;
      error?: string;
      code?: string;
      state?: WorkerStateMirror;
    }
  | {
      kind: "event";
      channel: "session" | "plugin" | "renderer" | "state";
      data: unknown;
      rendererChannel?: string;
    }
  | { kind: "bridgeInvoke"; id: string; op: WorkerBridgeOp; args: unknown[] }
  | { kind: "fatal"; error: string };

export function createEmptyWorkerStateMirror(): WorkerStateMirror {
  return {
    cwd: "",
    initialized: false,
    busy: false,
    extensionsBound: false,
    session: null,
    model: null,
    availableThinkingLevels: ["off", "minimal", "low", "medium", "high", "xhigh"],
    currentAgentPreset: null,
    mcpStatus: [],
    mcpCapabilityGovernance: null,
    plugins: [],
    pluginSnapshot: null,
    pluginReadiness: null,
    commands: [],
    tools: [],
    archivedSessionIds: [],
    loadedSessionIds: [],
    pendingUiRequestIds: [],
    authStatus: { ready: false, hasAuthFile: false, providers: [] },
    sessionStats: {
      totalMessages: 0,
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
    },
  };
}
