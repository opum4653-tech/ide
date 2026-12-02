/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type {
  DeepSeekCordisInvocation,
  DeepSeekCordisRuntimeSnapshot,
} from "@ninide/plugin-host";

export type BridgeContext = {
  get?: (key: string) => unknown;
} | null;

export type BridgeRemoteDispatcher = {
  invoke: (value: unknown, context: unknown) => Promise<unknown>;
};

export type BridgeServiceContext = unknown;

function isNamedRemoteRequest(request: unknown): boolean {
  if (!request || typeof request !== "object" || Array.isArray(request)) return false;
  const value = request as Record<string, unknown>;
  return typeof value.namespace === "string"
    && typeof value.method === "string"
    && value.args !== undefined
    && Boolean(value.args)
    && typeof value.args === "object"
    && !Array.isArray(value.args)
    && Object.getPrototypeOf(value.args) === Object.prototype;
}

export function invokeRemote(args: {
  context: BridgeContext;
  remoteDispatcher: BridgeRemoteDispatcher;
  remoteServiceContext: () => BridgeServiceContext;
  request: unknown;
}): Promise<unknown> {
  const gateway = args.context?.get?.("typertGateway") as
    | { invoke?: (value: unknown) => Promise<unknown> }
    | undefined;

  if (gateway && typeof gateway.invoke === "function" && isNamedRemoteRequest(args.request)) {
    return gateway.invoke(args.request);
  }
  return args.remoteDispatcher.invoke(args.request, args.remoteServiceContext());
}

export function deepSeekCordisSnapshot(
  source: DeepSeekCordisRuntimeSnapshot | null,
): DeepSeekCordisRuntimeSnapshot | null {
  return source ? structuredClone(source) : null;
}

export function deepSeekPiBridgeDescription<P, C>(protocol: P, capabilities: C): {
  protocol: P;
  runtime: "pi";
  capabilities: C;
} {
  return {
    protocol,
    runtime: "pi",
    capabilities,
  };
}

export async function invokeDeepSeekCordis(
  runtime: { invoke: (invocation: DeepSeekCordisInvocation) => Promise<unknown> } | null,
  invocation: DeepSeekCordisInvocation,
): Promise<unknown> {
  if (!runtime) throw new Error("deepseek-cordis: runtime is not active");
  return runtime.invoke(invocation);
}
