/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { SessionManager, type AgentSession } from "@earendil-works/pi-coding-agent";
import { generateTraceId } from "@app/logging-shared";
import {
  hostReceived as hostReceivedLog,
  hostDispatched as hostDispatchedLog,
  hostFailed as hostFailedLog,
} from "../../../../../../packages/agents/main/src/agentHostLog";
import { type AgentHostState } from "../../../../../../packages/agents/main/src/core/stateShape";

let state: AgentHostState | null = null;

let initializeImpl: (opts?: { cwd?: string; sessionPath?: string; force?: boolean }) => Promise<void> = async () => undefined;
let rebindSessionImpl: (sessionPath: string, cwd: string) => Promise<void> = async () => undefined;
let persistPiSessionHeaderImpl: (session: AgentSession) => Promise<void> = async () => undefined;
let setModelImpl: (modelId: string) => Promise<unknown> = async () => undefined;
let piSessionDirImpl: (cwd: string) => string = () => "";
let newSessionQueue: Promise<void> = Promise.resolve();

function runSerializedNewSession<T>(op: () => Promise<T>): Promise<T> {
  const next = newSessionQueue.then(op, op);
  newSessionQueue = next.then(() => undefined, () => undefined);
  return next;
}

export interface InstallSessionSwapDeps {
  state: AgentHostState;
   
  initialize: (opts?: { cwd?: string; sessionPath?: string; force?: boolean }) => Promise<void>;
   
  rebindSession: (sessionPath: string, cwd: string) => Promise<void>;
   
  persistPiSessionHeader: (session: AgentSession) => Promise<void>;
   
  setModel: (modelId: string) => Promise<unknown>;
   
  piSessionDir: (cwd: string) => string;
}

export function installSessionSwap(deps: InstallSessionSwapDeps): void {
  if (deps.state) state = deps.state;
  if (deps.initialize) initializeImpl = deps.initialize;
  if (deps.rebindSession) rebindSessionImpl = deps.rebindSession;
  if (deps.persistPiSessionHeader) persistPiSessionHeaderImpl = deps.persistPiSessionHeader;
  if (deps.setModel) setModelImpl = deps.setModel;
  if (deps.piSessionDir) piSessionDirImpl = deps.piSessionDir;
}

export function __resetSessionSwapForTest(): void {
  state = null;
  initializeImpl = async () => undefined;
  rebindSessionImpl = async () => undefined;
  persistPiSessionHeaderImpl = async () => undefined;
  setModelImpl = async () => undefined;
  piSessionDirImpl = () => "";
  newSessionQueue = Promise.resolve();
}

export interface NewSessionResult {
  sessionId?: string;
  sessionFile?: string;
  cwd: string;
  model?: { provider?: string; id?: string };
}

export async function newSession(
  cwd: string,
  modelId?: string,
  options?: { traceId?: string; sessionId?: string },
): Promise<NewSessionResult> {
  if (!state) throw new Error("session-swap: not installed");

  const hostState = state;
  const traceId = options?.traceId ?? generateTraceId();
  const sessionId = options?.sessionId;
  hostReceivedLog("agent:new-session", traceId, sessionId);
  try {
    const result = await runSerializedNewSession(async (): Promise<NewSessionResult> => {
      await initializeImpl({ cwd });

      const newManager = SessionManager.create(cwd, piSessionDirImpl(cwd));
      const newSessionPath = newManager.getSessionFile();
      if (!newSessionPath) {
        throw new Error("SessionManager.create did not return a session file path");
      }

      await rebindSessionImpl(newSessionPath, cwd);

      const session = hostState.session;
      if (session) {
        await persistPiSessionHeaderImpl(session);
        const mountedPresetId = hostState.presetSessionRuntime?.id;
        if (mountedPresetId) {
          try {
            session.sessionManager.appendCustomEntry("app/agent-preset", {
              id: mountedPresetId,
              version: 1,
            });
          } catch (error) {
            console.warn("[app] failed to stamp preset on new session", error);
          }
        }
      }
      if (modelId?.trim()) await setModelImpl(modelId.trim());
      return {
        sessionId: session?.sessionId,
        sessionFile: session?.sessionFile,
        cwd,
        model: session?.model ? { provider: session.model.provider, id: session.model.id } : undefined,
      };
    });
    hostDispatchedLog("agent:new-session", traceId, result.sessionId ?? sessionId);
    return result;
  } catch (error) {
    hostFailedLog("agent:new-session", traceId, error);
    throw error;
  }
}

const inFlightEnsureNewSession = new Map<string, Promise<NewSessionResult>>();

export async function ensureNewSession(
  cwd: string,
  modelId?: string,
  options?: { traceId?: string },
): Promise<NewSessionResult> {
  const key = `${cwd}\0${modelId ?? ""}`;
  const existing = inFlightEnsureNewSession.get(key);
  if (existing) return existing;

  const traceId = options?.traceId ?? generateTraceId();
  const promise = newSession(cwd, modelId, { traceId }).finally(() => {
    inFlightEnsureNewSession.delete(key);
  });
  inFlightEnsureNewSession.set(key, promise);
  return promise;
}

export function __resetInFlightEnsureNewSessionForTest(): void {
  inFlightEnsureNewSession.clear();
}
