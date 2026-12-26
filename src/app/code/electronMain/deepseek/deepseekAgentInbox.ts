/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";
import { symbols, type Context } from "@app/cordis";
import { hashLifecycleSecret, lifecycleEntry, lifecycleEvent, lifecycleRevisionFromEntries, APP_LIFECYCLE_CUSTOM_TYPE } from "@app/coreSession/lifecycle";
import type {
  DeepSeekAgentEventEntry,
  DeepSeekAgentOptions,
  DeepSeekAgentRequestEntry,
  DeepSeekAgentSetupEntry,
  DeepSeekAgentView,
  DeepSeekInboxEntry,
  DeepSeekInboxMessage,
  DeepSeekInboxTarget,
  DeepSeekNinsorAgentRuntime,
  DeepSeekToolExecution,
} from "./deepseekTypes";

export const DEFAULT_AGENT_MAX_RETRIES = 2;

export type AgentRequestFailure = {
  code: string;
  message: string;
  kind: "provider" | "agent";
  retryable: boolean;
};

export type AgentWaterfallNext<T> = () => Promise<T>;
export type AgentRequestErrorAction = { kind: "retry" } | undefined;

export function textFromAgentMessage(message: unknown): string {
  if (typeof message === "string") return message;
  if (!message || typeof message !== "object") return "";
  const record = message as Record<string, unknown>;
  const content = record.content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((part) => {
    if (typeof part === "string") return part;
    if (!part || typeof part !== "object") return "";
    const value = part as Record<string, unknown>;
    return typeof value.text === "string" ? value.text : "";
  }).join("");
}

export function textFromAgentMessages(messages: unknown): string | undefined {
  if (!Array.isArray(messages)) return undefined;
  const text = messages.map(textFromAgentMessage).filter(Boolean).join("\n\n");
  return text || undefined;
}

export function jsonAgentValue(value: unknown): unknown {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : String(value);
  if (Array.isArray(value)) return value.map(jsonAgentValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, jsonAgentValue(item)]));
  }
  return String(value);
}

export function createInboxMessage(message: unknown): DeepSeekInboxMessage {
  const text = textFromAgentMessage(message);
  if (!text) throw new Error("dsh-agent: inbox messages must contain text content");
  const record = message && typeof message === "object" ? message as Record<string, unknown> : {};
  return {
    ...record,
    id: typeof record.id === "string" && record.id ? record.id : randomUUID(),
    role: "user",
    content: [{ type: "text", text }],
    timestamp: typeof record.timestamp === "number" ? record.timestamp : Date.now(),
  };
}

export function createAgentInbox(source: DeepSeekNinsorAgentRuntime): {
  nextTurn: DeepSeekInboxMessage[];
  nextStep: DeepSeekInboxMessage[];
  hasPending: boolean;
  clear: () => void;
  append: (target: DeepSeekInboxTarget, message: DeepSeekInboxMessage) => void;
  prepend: (target: DeepSeekInboxTarget, message: DeepSeekInboxMessage) => void;
  replace: (messageId: string, message: DeepSeekInboxMessage) => boolean;
  remove: (messageId: string) => boolean;
  claim: (target: DeepSeekInboxTarget) => DeepSeekInboxMessage[];
} {
  const state = { nextTurn: [] as DeepSeekInboxMessage[], nextStep: [] as DeepSeekInboxMessage[] };
  const entries = source.getEntries?.() ?? [];
  for (const entry of entries) {
    if (!entry || typeof entry !== "object" || (entry as { type?: unknown }).type !== "custom" || (entry as { customType?: unknown }).customType !== "deepseek/agent-inbox") continue;
    const data = (entry as DeepSeekInboxEntry).data;
    if (!data?.operation || !data.target && data.operation !== "clear") continue;
    const target = data.target === "next-step" ? state.nextStep : state.nextTurn;
    const message = data.message;
    if (data.operation === "append" && message) target.push(message);
    else if (data.operation === "prepend" && message) target.unshift(message);
    else if (data.operation === "replace" && data.messageId && data.replacement) {
      const index = [...state.nextTurn, ...state.nextStep].findIndex((item) => item.id === data.messageId);
      if (index >= 0) {
        const list = index < state.nextTurn.length ? state.nextTurn : state.nextStep;
        list[index < state.nextTurn.length ? index : index - state.nextTurn.length] = data.replacement;
      }
    } else if (data.operation === "remove" && data.messageId) {
      for (const list of [state.nextStep, state.nextTurn]) {
        const index = list.findIndex((item) => item.id === data.messageId);
        if (index >= 0) list.splice(index, 1);
      }
    } else if (data.operation === "clear") {
      state.nextStep.splice(0);
      state.nextTurn.splice(0);
    } else if (data.operation === "claim") {
      for (const messageId of data.claimedIds ?? []) {
        for (const list of [state.nextStep, state.nextTurn]) {
          const index = list.findIndex((item) => item.id === messageId);
          if (index >= 0) list.splice(index, 1);
        }
      }
    }
  }
  const persist = (data: Record<string, unknown>): void => {
    source.appendCustomEntry?.("deepseek/agent-inbox", { version: 1, ...data });
  };
  const listFor = (target: DeepSeekInboxTarget): DeepSeekInboxMessage[] => target === "next-step" ? state.nextStep : state.nextTurn;
  const append = (target: DeepSeekInboxTarget, message: DeepSeekInboxMessage): void => {
    const list = listFor(target);
    if ([...state.nextTurn, ...state.nextStep].some((item) => item.id === message.id)) throw new Error(`dsh-agent: inbox message "${message.id}" already exists`);
    persist({ operation: "append", target, message });
    list.push(message);
  };
  const prepend = (target: DeepSeekInboxTarget, message: DeepSeekInboxMessage): void => {
    const list = listFor(target);
    if ([...state.nextTurn, ...state.nextStep].some((item) => item.id === message.id)) throw new Error(`dsh-agent: inbox message "${message.id}" already exists`);
    persist({ operation: "prepend", target, message });
    list.unshift(message);
  };
  const remove = (messageId: string): boolean => {
    for (const [target, list] of [["next-step", state.nextStep], ["next-turn", state.nextTurn]] as const) {
      const index = list.findIndex((item) => item.id === messageId);
      if (index >= 0) {
        persist({ operation: "remove", target, messageId });
        list.splice(index, 1);
        return true;
      }
    }
    return false;
  };
  const replace = (messageId: string, message: DeepSeekInboxMessage): boolean => {
    if ([...state.nextTurn, ...state.nextStep].some((item) => item.id === message.id && item.id !== messageId)) throw new Error(`dsh-agent: inbox message "${message.id}" already exists`);
    for (const [target, list] of [["next-step", state.nextStep], ["next-turn", state.nextTurn]] as const) {
      const index = list.findIndex((item) => item.id === messageId);
      if (index >= 0) {
        persist({ operation: "replace", target, messageId, replacement: message });
        list[index] = message;
        return true;
      }
    }
    return false;
  };
  const clear = (): void => {
    if (!state.nextTurn.length && !state.nextStep.length) return;
    persist({ operation: "clear" });
    state.nextTurn.splice(0);
    state.nextStep.splice(0);
  };
  const claim = (target: DeepSeekInboxTarget): DeepSeekInboxMessage[] => {
    const claimed = [...state.nextStep, ...(target === "next-turn" ? state.nextTurn.slice(0, 1) : [])];
    if (claimed.length) {
      persist({ operation: "claim", target, claimedIds: claimed.map((message) => message.id) });
      state.nextStep.splice(0);
      if (target === "next-turn") state.nextTurn.splice(0, 1);
    }
    return claimed;
  };
  return { nextTurn: state.nextTurn, nextStep: state.nextStep, get hasPending() { return state.nextTurn.length > 0 || state.nextStep.length > 0; }, clear, append, prepend, replace, remove, claim };
}

export function restoreAgentCoordinates(source: DeepSeekNinsorAgentRuntime): { turn: number; step: number } {
  let turn = 0;
  let step = 0;
  for (const entry of source.getEntries?.() ?? []) {
    if (!entry || typeof entry !== "object" || (entry as DeepSeekAgentEventEntry).type !== "custom") continue;
    const custom = entry as { customType?: unknown; data?: DeepSeekAgentEventEntry["data"] };
    if (custom.customType !== "deepseek/agent-event") continue;
    const payload = custom.data?.data;
    if (!payload || typeof payload !== "object") continue;
    const record = payload as { turn?: unknown; step?: unknown };
    if (typeof record.turn === "number") turn = Math.max(turn, record.turn);
    if (typeof record.step === "number") step = Math.max(step, record.step);
  }
  return { turn, step };
}

export function restoreAgentRequest(source: DeepSeekNinsorAgentRuntime): DeepSeekAgentOptions | undefined {
  let restored: DeepSeekAgentOptions | undefined;
  for (const entry of source.getEntries?.() ?? []) {
    if (!entry || typeof entry !== "object" || (entry as DeepSeekAgentRequestEntry).type !== "custom") continue;
    const custom = entry as DeepSeekAgentRequestEntry;
    if (custom.customType !== "deepseek/agent-request" || !custom.data || typeof custom.data !== "object") continue;
    const provider = typeof custom.data.provider === "string" && custom.data.provider.trim() ? custom.data.provider : undefined;
    const model = typeof custom.data.model === "string" && custom.data.model.trim() ? custom.data.model : undefined;
    const maxTokens = typeof custom.data.maxTokens === "number" && Number.isSafeInteger(custom.data.maxTokens) && custom.data.maxTokens > 0 ? custom.data.maxTokens : undefined;
    const maxRetries = typeof custom.data.maxRetries === "number" && Number.isSafeInteger(custom.data.maxRetries) && custom.data.maxRetries >= 0 ? Math.min(custom.data.maxRetries, 10) : undefined;
    if (provider && model) restored = { provider, model, ...(maxTokens === undefined ? {} : { maxTokens }), ...(maxRetries === undefined ? {} : { maxRetries }) };
  }
  return restored;
}

export type AgentSetupTransaction = {
  operation: "begin" | "commit" | "rollback";
  revision: number;
  lifecycleSource?: "startup" | "resume";
};

export function restoreAgentSetupTransaction(source: DeepSeekNinsorAgentRuntime): AgentSetupTransaction | undefined {
  let latest: AgentSetupTransaction | undefined;
  for (const entry of source.getEntries?.() ?? []) {
    if (!entry || typeof entry !== "object" || (entry as DeepSeekAgentSetupEntry).type !== "custom") continue;
    const custom = entry as DeepSeekAgentSetupEntry;
    if (custom.customType !== "deepseek/agent-setup" || !custom.data || typeof custom.data !== "object") continue;
    const revision = custom.data.revision;
    if (!Number.isSafeInteger(revision) || (revision as number) < 1) continue;
    const operation = custom.data.operation;
    if (operation !== "begin" && operation !== "commit" && operation !== "rollback") continue;
    latest = {
      operation,
      revision: revision as number,
      ...(custom.data.lifecycleSource === "startup" || custom.data.lifecycleSource === "resume" ? { lifecycleSource: custom.data.lifecycleSource } : {}),
    };
  }
  return latest;
}

export function appendAgentSetupTransaction(
  source: DeepSeekNinsorAgentRuntime,
  operation: AgentSetupTransaction["operation"],
  lifecycleSource: "startup" | "resume",
  revision: number,
  extra: Record<string, unknown> = {},
): void {
  const data = jsonAgentValue({ version: 1, operation, lifecycleSource, revision, ...extra });
  source.appendCustomEntry?.("deepseek/agent-setup", data);
  const revisionFromLog = lifecycleRevisionFromEntries(source.getEntries?.() ?? []);
  source.appendCustomEntry?.(APP_LIFECYCLE_CUSTOM_TYPE, lifecycleEntry(lifecycleEvent({
    operation: "agent-setup",
    phase: operation,
    revision: revisionFromLog + 1,
    agentId: source.sessionId,
    sessionId: source.sessionId,
    ...(typeof extra.reason === "string" ? { reason: extra.reason } : {}),
    ...(typeof extra.recoveredRevision === "number" ? { recoveredRevision: extra.recoveredRevision } : {}),
  })));
}

export function appendAgentLeaseLifecycle(source: DeepSeekNinsorAgentRuntime, phase: "begin" | "renew" | "release", token: string): void {
  const revision = lifecycleRevisionFromEntries(source.getEntries?.() ?? []) + 1;
  source.appendCustomEntry?.(APP_LIFECYCLE_CUSTOM_TYPE, lifecycleEntry(lifecycleEvent({
    operation: "agent-lease",
    phase,
    revision,
    agentId: source.sessionId,
    sessionId: source.sessionId,
    leaseTokenHash: hashLifecycleSecret(token),
  })));
}

export function normalizedAgentOptions(options: DeepSeekAgentOptions): DeepSeekAgentOptions {
  const maxRetries = options.maxRetries === undefined
    ? DEFAULT_AGENT_MAX_RETRIES
    : Number.isSafeInteger(options.maxRetries) && options.maxRetries >= 0
      ? Math.min(options.maxRetries, 10)
      : (() => { throw new Error("dsh-agent-loop: maxRetries must be a non-negative safe integer"); })();
  return { ...options, maxRetries };
}

export function persistAgentRequestError(source: DeepSeekNinsorAgentRuntime, data: Record<string, unknown>): void {
  source.appendCustomEntry?.("deepseek/agent-request-error", jsonAgentValue({ version: 1, ...data }));
}

const agentScopeKey = Symbol("app.deepseek.agent.scope");
type AgentScopeToken = object;
const agentScopeParents = new WeakMap<AgentScopeToken, AgentScopeToken | undefined>();

export type AgentScopeCarrier = {
  [symbols.filter]?: (listenerContext: Context) => boolean;
};

export function createAgentScope(ownerContext: Context): { context: Context; carrier: AgentScopeCarrier } {
  const token: AgentScopeToken = {};
  const parent = (ownerContext as Context & { [agentScopeKey]?: AgentScopeToken })[agentScopeKey];
  agentScopeParents.set(token, parent);
  const context = ownerContext.extend({ [agentScopeKey]: token });
  const carrier: AgentScopeCarrier = {
    [symbols.filter](listenerContext: Context): boolean {
      const listenerToken = (listenerContext as Context & { [agentScopeKey]?: AgentScopeToken })[agentScopeKey];
      if (!listenerToken) return true;
      for (let current: AgentScopeToken | undefined = token; current; current = agentScopeParents.get(current)) {
        if (current === listenerToken) return true;
      }
      return false;
    },
  };
  return { context, carrier };
}

export function toolExecutionPayload(agent: DeepSeekAgentView, toolCallId: string, toolName: string, args: unknown, signal: AbortSignal | undefined): DeepSeekToolExecution {
  return { agent, toolCallId, toolName, args, signal };
}

export function freezeToolResultSnapshot(value: unknown): unknown {
  const seen = new WeakSet<object>();
  const freeze = (candidate: unknown): unknown => {
    if (!candidate || typeof candidate !== "object") return candidate;
    if (seen.has(candidate)) return candidate;
    seen.add(candidate);
    try {
      Object.freeze(candidate);
    } catch {
      return candidate;
    }
    for (const nested of Object.values(candidate as Record<string, unknown>)) freeze(nested);
    return candidate;
  };
  return freeze(value);
}

export async function runAgentWaterfall<T>(context: Context, carrier: AgentScopeCarrier, name: string, payload: Record<string, unknown>, fallback: AgentWaterfallNext<T>): Promise<T> {
  const serial = (context as unknown as { serial?: (thisArg: AgentScopeCarrier, event: string, payload: unknown, next: AgentWaterfallNext<T>) => Promise<T | undefined> }).serial;
  if (!serial) return fallback();
  const result = await serial(carrier, name, payload, fallback);
  return result === undefined ? fallback() : result;
}

export function agentAssistantFailure(messages: readonly unknown[]): AgentRequestFailure | undefined {
  const last = messages.at(-1);
  if (!last || typeof last !== "object") return undefined;
  const record = last as Record<string, unknown>;
  if (record.role !== "assistant" || record.stopReason !== "error") return undefined;
  return { code: typeof record.errorMessage === "string" ? "PI_PROVIDER_ERROR" : "PI_AGENT_ERROR", message: typeof record.errorMessage === "string" ? record.errorMessage : "Pi agent request failed", kind: "provider", retryable: true };
}

export function agentThrownFailure(error: unknown): AgentRequestFailure {
  const message = error instanceof Error ? error.message : String(error);
  const code = error && typeof error === "object" && typeof (error as { code?: unknown }).code === "string"
    ? (error as { code: string }).code
    : "PI_PROVIDER_ERROR";
  return { code, message, kind: "provider", retryable: !/invalid|unsupported|permission|denied/i.test(message) };
}
