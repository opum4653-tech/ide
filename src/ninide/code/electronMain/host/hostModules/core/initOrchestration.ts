/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { generateTraceId } from "@ninide/logging-shared";
import {
  hostReceived as hostReceivedLog,
  hostDispatched as hostDispatchedLog,
  hostFailed as hostFailedLog,
} from "../../core/agentHostLog";
import { getInitialisationPromise as getLifecycleInitPromise, setInitialisationPromise as setLifecycleInitPromise } from "./lifecycle";

let initializeImpl: (opts?: { cwd?: string; sessionPath?: string; force?: boolean; traceId?: string; sessionId?: string }) => Promise<void> = async () => undefined;
let enqueueLifecycleImpl: <T>(operation: () => Promise<T>) => Promise<T> = async (op) => op();
let getCurrentSessionIdImpl: () => string | undefined = () => undefined;

export interface InstallInitOrchestrationDeps {
   
  initialize: (opts?: { cwd?: string; sessionPath?: string; force?: boolean; traceId?: string; sessionId?: string }) => Promise<void>;
   
  enqueueLifecycle: <T>(operation: () => Promise<T>) => Promise<T>;
   
  getCurrentSessionId?: () => string | undefined;
}

export function installInitOrchestration(deps: InstallInitOrchestrationDeps): void {
  if (deps.initialize) initializeImpl = deps.initialize;
  if (deps.enqueueLifecycle) enqueueLifecycleImpl = deps.enqueueLifecycle;
  getCurrentSessionIdImpl = deps.getCurrentSessionId ?? (() => undefined);
}

export function __resetInitOrchestrationForTest(): void {
  initializeImpl = async () => undefined;
  enqueueLifecycleImpl = async (op) => op();
  getCurrentSessionIdImpl = () => undefined;
  setLifecycleInitPromise(null);
}

export interface InitOpts {
  cwd?: string;
  sessionPath?: string;
  force?: boolean;
  traceId?: string;
  sessionId?: string;
}

export function init(opts?: InitOpts): Promise<void> {
  const traceId = opts?.traceId ?? generateTraceId();
  const sessionId = opts?.sessionId ?? getCurrentSessionIdImpl();
  hostReceivedLog("agent:init", traceId, sessionId);
  const promise = enqueueLifecycleImpl(() => initializeImpl(opts));
  setLifecycleInitPromise(promise);
  void promise.then(
    () => {
      if (getLifecycleInitPromise() === promise) setLifecycleInitPromise(null);
      hostDispatchedLog("agent:init", traceId, sessionId);
    },
    (error) => {
      if (getLifecycleInitPromise() === promise) setLifecycleInitPromise(null);
      hostFailedLog("agent:init", traceId, error);
    },
  );
  return promise;
}

export function getInitialisationPromise(): Promise<void> | null {
  return getLifecycleInitPromise();
}

export function __resetInitialisationPromiseForTest(): void {
  setLifecycleInitPromise(null);
}
