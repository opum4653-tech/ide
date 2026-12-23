/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { DeepSeekCordisInvocation, DeepSeekCordisRuntimeSnapshot } from "@app/plugin-host";
import { type AgentHostState } from "./stateShape";
import type { AgentHostUiRequestValue as UiRequestValue } from "./stateShape";
import { createDefaultAgentHostState } from "./defaultState";
import { invokeDeepSeekCordis as invokeDeepSeekCordisOnRuntime } from "../../../../../src/app/code/electronMain/host/providers/deepseek/bridge";

export const DEEPSEEK_PI_BRIDGE_PROTOCOL = "app.pi.v1" as const;

export const DEEPSEEK_PI_CAPABILITIES = {
	session: ["get", "list", "listWorkspaces"],
	web: ["status", "search", "fetch"],
	subagent: ["list", "prompt", "interrupt"],
} as const;

let state: AgentHostState | null = null;
const DSH_DEFAULT_STATE_KEY = "__appDshDefaultState__";

export interface InstallDshBridgeHelpersDeps {
  state: AgentHostState;
}

export function installDshBridgeHelpers(deps: InstallDshBridgeHelpersDeps): void {
  if (deps.state) state = deps.state;
  __registerDefaultState(deps.state);
}

export function __registerDefaultState(s: AgentHostState): void {
  const g = globalThis as unknown as Record<string, AgentHostState>;
  g[DSH_DEFAULT_STATE_KEY] = s;
}

export function __resetDshBridgeHelpersForTest(): void {
  state = null;
  const g = globalThis as unknown as Record<string, unknown>;
  delete g[DSH_DEFAULT_STATE_KEY];
}

export function questionAnswer(value: UiRequestValue, questionKey?: string): string | undefined {
  if (typeof value === "string") return value;
  if (!value || typeof value !== "object" || !("answers" in value)) return undefined;
  const answer = (questionKey ? value.answers[questionKey] : undefined) ?? Object.values(value.answers)[0];
  if (Array.isArray(answer)) return answer[0];
  const note = value.annotations
    ? (questionKey ? value.annotations[questionKey]?.notes : undefined)
      ?? Object.values(value.annotations).map((entry) => entry.notes).find((entry): entry is string => Boolean(entry))
    : undefined;
  return note || answer;
}

export function deepSeekCordisSnapshot(): DeepSeekCordisRuntimeSnapshot | null {
  const resolved = state
    ?? (globalThis as unknown as Record<string, AgentHostState | undefined>)[DSH_DEFAULT_STATE_KEY]
    ?? null;
  if (!resolved) throw new Error("dsh-bridge-helpers: not installed");
  return resolved.deepSeekCordisSnapshot;
}

export function deepSeekPiBridgeDescription(): {
  protocol: typeof DEEPSEEK_PI_BRIDGE_PROTOCOL;
  runtime: "pi";
  capabilities: typeof DEEPSEEK_PI_CAPABILITIES;
} {
  return {
    protocol: DEEPSEEK_PI_BRIDGE_PROTOCOL,
    runtime: "pi" as const,
    capabilities: DEEPSEEK_PI_CAPABILITIES,
  };
}

export async function invokeDeepSeekCordis(invocation: DeepSeekCordisInvocation): Promise<unknown> {
  if (!state) throw new Error("dsh-bridge-helpers: not installed");
  return invokeDeepSeekCordisOnRuntime(state.deepSeekCordisRuntime, invocation);
}
