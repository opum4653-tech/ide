/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type * as AgentHostModule from "../../../../platform/agent/node/agent/agentHost";

import { getAgentWorkerClient, shouldUseAgentWorkerProcess } from "../../agent/workerClient";
import { createWorkerAgentHostProxy } from "../../agent/workerAgentProxy";

let _agentHostBinding: typeof AgentHostModule.agentHost | null = null;
let _agentHostLoadPromise: Promise<typeof AgentHostModule.agentHost> | null = null;

export function bindAgentHost(host: typeof AgentHostModule.agentHost): void {
  _agentHostBinding = host;
  _agentHostLoadPromise = Promise.resolve(host);
}

let _agentHostModule: typeof AgentHostModule | null = null;

let _bindRendererEventEmitter: typeof AgentHostModule.bindRendererEventEmitter | null = null;
export function bindRendererEventEmitterFn(fn: typeof AgentHostModule.bindRendererEventEmitter): void {
  _bindRendererEventEmitter = fn;
}

export function ensureAgentHostLoaded(): Promise<typeof AgentHostModule.agentHost> {
  if (_agentHostBinding) return Promise.resolve(_agentHostBinding);
  if (process.env.APP_AGENT_DISABLED === "1" || process.env.APP_STANDALONE === "1") {
    return Promise.reject(new Error("Agent runtime is disabled (standalone software mode)"));
  }
  if (shouldUseAgentWorkerProcess()) {
    const client = getAgentWorkerClient();
    const workerProxy = createWorkerAgentHostProxy(client);
    _agentHostBinding = workerProxy as unknown as typeof AgentHostModule.agentHost;
    _bindRendererEventEmitter = ((cb: (channel: string, payload: unknown) => void) =>
      client.setRendererEmitter(cb)) as unknown as typeof AgentHostModule.bindRendererEventEmitter;
    if (!_agentHostLoadPromise) {
      const start = client
        .ensureStarted()
        .then(() => workerProxy as unknown as typeof AgentHostModule.agentHost);
      start.catch(() => {
        if (_agentHostLoadPromise === start) _agentHostLoadPromise = null;
      });
      _agentHostLoadPromise = start;
    }
    return _agentHostLoadPromise;
  }
  if (_agentHostLoadPromise) return _agentHostLoadPromise;
  _agentHostLoadPromise = (async () => {
    const { installAgentHostAdapter } = await import("../../agent/agentHostAdapter");
    installAgentHostAdapter();
    const mod = await import("../../../../platform/agent/node/agent/agentHost");
    _agentHostBinding = mod.agentHost;
    _agentHostModule = mod;
    if (!_bindRendererEventEmitter) _bindRendererEventEmitter = mod.bindRendererEventEmitter;
    const { installQuitGate, quitGateState } = await import("../../agent/quitGate");
    if (!quitGateState.quitGateInstalled) {
      quitGateState.quitGateInstalled = true;
      installQuitGate({
        listActiveTasks: () => [...mod.state.runningTasks.values()] as never,
        killTask: async (taskId) => { await mod.agentHost.killTask(taskId); },
        dispose: () => mod.agentHost.dispose(),
      });
    }
    return mod.agentHost;
  })();
  return _agentHostLoadPromise;
}

export const agentHost: typeof AgentHostModule.agentHost = new Proxy(
  {} as typeof AgentHostModule.agentHost,
  {
    get(_target, prop) {
      if (_agentHostBinding) {
        const value = (_agentHostBinding as unknown as Record<string | symbol, unknown>)[prop];
        return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(_agentHostBinding) : value;
      }
      if (!_agentHostLoadPromise) {
        throw new Error(
          `agentHost.${String(prop)} accessed before module load initiated; ` +
          `this is a programming error — use the async API or call ensureAgentHostLoaded()`,
        );
      }
      throw new Error(
        `agentHost.${String(prop)} accessed while module load is in flight; ` +
        `await ensureAgentHostLoaded() first or use bindAgentHost() to bind synchronously. ` +
        `(the load promise is still resolving — retry the access in a microtask)`,
      );
    },
    has(_target, prop) {
      return _agentHostBinding ? prop in (_agentHostBinding as object) : false;
    },
  },
);

export const bindRendererEventEmitter: typeof AgentHostModule.bindRendererEventEmitter = ((callback) => {
  if (!_bindRendererEventEmitter) {
    void ensureAgentHostLoaded();
    throw new Error(
      "bindRendererEventEmitter called before bindRendererEventEmitterFn() and module load is in flight",
    );
  }
  return _bindRendererEventEmitter(callback);
}) as typeof AgentHostModule.bindRendererEventEmitter;

export function emitRendererEvent(channel: string, payload: unknown): void {
  if (_agentHostModule) {
    _agentHostModule.emitRendererEvent(channel, payload);
    return;
  }
  if (shouldUseAgentWorkerProcess()) {
    getAgentWorkerClient().emitRendererEvent(channel, payload);
    return;
  }
   
  void ensureAgentHostLoaded()
    .then(() => { _agentHostModule?.emitRendererEvent(channel, payload); })
    .catch(() => {   });
}

export function agentHostReady(): Promise<typeof AgentHostModule.agentHost> {
  return ensureAgentHostLoaded();
}
