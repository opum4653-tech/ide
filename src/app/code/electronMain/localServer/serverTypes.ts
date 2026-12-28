/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ServerResponse } from "node:http";
import type WebSocket from "ws";
import type { rpcError, rpcValue, ClientRequest } from "@app/pluginHost";
import type { RemoteRelayServer } from "@app/collaborationNetwork";
import type { AppLifecycleEvent } from "@app/coreSession/lifecycle";
import type { DeepSeekConnectionDispatchContext } from "../../../platform/agent/node/process/agentService";

export type HarnessServerAgent = {
  onEvent: (handler: (event: unknown) => void) => () => void;
  onPluginEvent: (handler: (event: { type: string; payload: unknown; sequence?: number; sessionSequence?: number }) => void) => () => void;
  pluginEvents: (query?: { sinceSequence?: number; limit?: number }) => Array<{ sequence: number; sessionSequence?: number; payload: unknown; type: string }>;
  sessionBaselines?: () => Array<{ sessionId: string; lastSeq: number }> | Promise<Array<{ sessionId: string; lastSeq: number }>>;
  sessionProjectionBaseline?: (sessionId: string) => { asOfSeq: number; values: Readonly<Record<string, unknown>> } | Promise<{ asOfSeq: number; values: Readonly<Record<string, unknown>> }>;
  listSubagentChildren?: (sessionId: string) => unknown[] | Promise<unknown[]>;
  listSessionJobs?: (sessionId: string) => unknown[];
  resolveUiRequest: (
    requestId: string,
    value:
      | string
      | boolean
      | { decision: "allow_always" }
      | { answers: Record<string, string | string[]>; annotations: Record<string, { preview?: string; notes?: string }> }
      | undefined,
  ) => boolean;
};

export type HarnessSessionCursor = Record<string, number>;

export type SessionFrame = {
  type: "session/event";
  sessionId: string;
  event: unknown;
  sequence?: number;
  eventSequence?: number;
};

export type HostFrame =
  | { type: "host/session-added"; sessionId: string; blank: boolean; cwd?: string }
  | { type: "host/session-removed"; sessionId: string }
  | { type: "host/session-status"; sessionId: string; running: boolean }
  | { type: "host/agent-error"; sessionId: string; message: string }
  | { type: "host/workspace-changed"; workspace: unknown }
  | { type: "host/workspace-removed"; workspaceId: string }
  | { type: "host/workspace-order-changed"; workspaceIds: string[] }
  | { type: "host/extensions-resolved"; builtins: string[]; paths: string[]; availableBuiltins: string[]; commands: string[] }
  | { type: "host/plugin-event"; event: string; payload: unknown }
  | { type: "host/remote-event"; event: string; args: unknown[] };

export type MuxFrame =
  | SessionFrame
  | { type: "session/projection"; sessionId: string; key: string; value: unknown; seq: number; snapshot?: true }
  | { type: "session/subscribed"; sessionId: string; lastSeq: number; snapshot?: true }
  | {
      type: "session/cursor-gap";
      sessionId: string;
      requested: number;
      lastSeq: number;
      reason?: "ahead" | "retention";
      earliestSeq?: number;
    }
  | { type: "approval/requested"; sessionId: string; approvalId: string; toolName: string; reason?: string }
  | { type: "approval/resolved"; sessionId: string; approvalId: string; outcome: "approved" | "denied" | "cancelled" }
  | { type: "question/requested"; sessionId: string; questionRpcId: string; questions: unknown[] }
  | { type: "question/resolved"; sessionId: string; questionRpcId: string; outcome: "answered" | "cancelled" }
  | { type: "session/jobs"; sessionId: string; jobs: readonly unknown[] };

export type ResumeFrame = { type: "connection/resume"; token: string; cursor: { sequence?: number; sessions?: HarnessSessionCursor } };
export type Frame = MuxFrame | HostFrame | ResumeFrame;
export type DownlinkFrame = { frame: Frame; rpcId?: string; sequence?: number };

export type Downlink = {
  socket: WebSocket;
  kind: "mux" | "host";
  sinceSequence?: number;
  sinceSessions?: HarnessSessionCursor;
  replaying: boolean;
  pending: DownlinkFrame[];
  resumeToken?: string;
  clientIdentity?: string;
};

export type SseDownlink = {
  response: ServerResponse;
  kind: "mux" | "host";
  sinceSequence?: number;
  sinceSessions?: HarnessSessionCursor;
  replaying: boolean;
  pending: DownlinkFrame[];
  closed: boolean;
  resumeToken?: string;
  clientIdentity?: string;
};

export type CachedRpc = {
  fingerprint: string;
  expiresAt: number;
  result: ReturnType<typeof rpcValue> | ReturnType<typeof rpcError>;
  pending?: Promise<ReturnType<typeof rpcValue> | ReturnType<typeof rpcError>>;
};

export const RPC_CACHE_TTL_MS = 60_000;
export const RPC_CACHE_LIMIT = 512;
export const RESUME_TOKEN_SESSION_LIMIT = 64;

export type HarnessServerConfig = {
  host?: string;
  port?: number;
  authToken?: string;
  resumeTokenSecret?: string;
  resumeTokenIdentity?: string;
  rpcCachePath?: string;
  rpcCacheIdentity?: string;
  sideEffectRpcMethods?: readonly string[];
  lifecycleJournal?: (sessionId: string, event: AppLifecycleEvent) => Promise<void>;
  recoveryClaimSecret?: string;
  recoveryClaimKeyId?: string;
  recoveryClaimVerificationKeys?: readonly { id: string; secret: string; expiresAt?: number }[];
  recoveryClaimIdentity?: string;
  logger?: (message: string, error?: unknown) => void;
  dispatchRpc: (request: ClientRequest, context?: DeepSeekConnectionDispatchContext) => Promise<unknown>;
  agent: HarnessServerAgent;
  buddyRelay?: RemoteRelayServer;
};

export type HarnessServerAddress = {
  host: string;
  port: number;
  baseUrl: string;
  token?: string;
};
