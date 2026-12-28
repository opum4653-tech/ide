/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import Anthropic from "@anthropic-ai/sdk";
import type {
  BetaManagedAgentsSessionErrorEvent,
  BetaManagedAgentsSessionStatusIdleEvent,
  BetaManagedAgentsStreamSessionEvents,
} from "@anthropic-ai/sdk/resources/beta/sessions";

export const MANAGED_AGENTS_BASE_URL = "https://run.camelai.com/anthropic";
export const MANAGED_AGENTS_API_KEY_ENV = "CAMELRUN_API_KEY";
export const MANAGED_AGENTS_DEFAULT_MODEL = "claude-sonnet-5-5";

const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
const DEFAULT_TURN_TIMEOUT_MS = 180_000;
const DEFAULT_AGENT_NAME = "Durable Agent";
const DEFAULT_FIRST_PROMPT =
  "Remember this codeword for my next message: MANGO. Reply with the single word: ready";
const DEFAULT_FOLLOW_UP_PROMPT = "What codeword did I ask you to remember? Reply with only the codeword.";
const DEFAULT_EXPECTED_FOLLOW_UP_TEXT = "MANGO";

export interface ManagedAgentsClientOptions {
  apiKey?: string;
  baseURL?: string;
  timeoutMs?: number;
  maxRetries?: number;
}

export interface ManagedAgentSessionHandle {
  environmentId: string;
  agentId: string;
  sessionId: string;
}

export type ManagedAgentTurnOutcome =
  | "completed"
  | "requires_action"
  | "retries_exhausted"
  | "budget_reached"
  | "terminated"
  | "error"
  | "timeout";

export interface ManagedAgentTurnResult {
  ok: boolean;
  outcome: ManagedAgentTurnOutcome;
  reply: string;
  eventsSeen: number;
  error?: string;
}

export interface ManagedAgentTurnOptions {
  timeoutMs?: number;
  seenEventIds?: Set<string>;
}

export interface ManagedAgentsVerificationOptions extends ManagedAgentsClientOptions {
  client?: Anthropic;
  model?: string;
  name?: string;
  firstPrompt?: string;
  followUpPrompt?: string;
  expectedFollowUpText?: string;
  turnTimeoutMs?: number;
}

export interface ManagedAgentsVerificationResult extends ManagedAgentSessionHandle {
  ok: boolean;
  baseURL: string;
  model: string;
  firstTurn: ManagedAgentTurnResult & { prompt: string };
  followUp?: ManagedAgentTurnResult & { prompt: string };
  error?: string;
}

export function normalizeManagedAgentsBaseURL(rawBaseURL?: string): string {
  const trimmed = (rawBaseURL ?? MANAGED_AGENTS_BASE_URL).trim();
  return trimmed.replace(/\/+$/u, "").replace(/\/v1$/u, "");
}

export function resolveManagedAgentsApiKey(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const raw = env[MANAGED_AGENTS_API_KEY_ENV]?.trim();
  return raw ? raw : undefined;
}

export function createManagedAgentsClient(options: ManagedAgentsClientOptions = {}): Anthropic {
  const apiKey = (options.apiKey ?? resolveManagedAgentsApiKey())?.trim();
  if (!apiKey) {
    throw new Error(`${MANAGED_AGENTS_API_KEY_ENV} is not set.`);
  }
  return new Anthropic({
    apiKey,
    baseURL: normalizeManagedAgentsBaseURL(options.baseURL),
    timeout: options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
    maxRetries: options.maxRetries ?? 1,
  });
}

export async function createManagedAgentSession(
  client: Anthropic,
  options: { name?: string; model?: string; system?: string } = {},
): Promise<ManagedAgentSessionHandle> {
  const name = options.name?.trim() || DEFAULT_AGENT_NAME;
  const environment = await client.beta.environments.create({
    name: `${name} environment`,
    config: { type: "cloud" },
  });
  const agent = await client.beta.agents.create({
    name,
    model: options.model?.trim() || MANAGED_AGENTS_DEFAULT_MODEL,
    ...(options.system ? { system: options.system } : {}),
    tools: [{ type: "agent_toolset_20260401" }],
  });
  const session = await client.beta.sessions.create({
    agent: agent.id,
    environment_id: environment.id,
  });
  return {
    environmentId: environment.id,
    agentId: agent.id,
    sessionId: session.id,
  };
}

function describeSessionError(event: BetaManagedAgentsSessionErrorEvent): string {
  return `${event.error.type}: ${event.error.message}`;
}

function idleOutcome(
  event: BetaManagedAgentsSessionStatusIdleEvent,
  reply: string,
  eventsSeen: number,
): ManagedAgentTurnResult {
  switch (event.stop_reason?.type) {
    case "end_turn":
      return reply
        ? { ok: true, outcome: "completed", reply, eventsSeen }
        : { ok: false, outcome: "completed", reply, eventsSeen, error: "Turn ended without an agent message." };
    case "requires_action":
      return {
        ok: false,
        outcome: "requires_action",
        reply,
        eventsSeen,
        error: "Agent stopped waiting for a tool confirmation or tool result.",
      };
    case "retries_exhausted":
      return {
        ok: false,
        outcome: "retries_exhausted",
        reply,
        eventsSeen,
        error: "Agent stopped after retries were exhausted.",
      };
    case "budget_reached":
      return {
        ok: false,
        outcome: "budget_reached",
        reply,
        eventsSeen,
        error: "Agent stopped because the session budget was reached.",
      };
    default:
      return {
        ok: false,
        outcome: "error",
        reply,
        eventsSeen,
        error: "Session became idle with an unknown stop reason.",
      };
  }
}

export async function runManagedAgentTurn(
  client: Anthropic,
  sessionId: string,
  prompt: string,
  options: ManagedAgentTurnOptions = {},
): Promise<ManagedAgentTurnResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TURN_TIMEOUT_MS;
  const seenEventIds = options.seenEventIds ?? new Set<string>();
  const stream = await client.beta.sessions.events.stream(sessionId);
  const replyParts: string[] = [];
  let eventsSeen = 0;
  let timedOut = false;
  let result: ManagedAgentTurnResult | undefined;

  const timer = setTimeout(() => {
    timedOut = true;
    stream.controller.abort();
  }, timeoutMs);

  try {
    await client.beta.sessions.events.send(sessionId, {
      events: [{ type: "user.message", content: [{ type: "text", text: prompt }] }],
    });

    try {
      for await (const event of stream as AsyncIterable<BetaManagedAgentsStreamSessionEvents>) {
        if ("id" in event) {
          if (seenEventIds.has(event.id)) continue;
          seenEventIds.add(event.id);
        }
        eventsSeen += 1;

        if (event.type === "agent.message") {
          const text = event.content
            .map((block) => (block.type === "text" ? block.text : ""))
            .join("");
          if (text.trim()) replyParts.push(text);
          continue;
        }

        const reply = replyParts.join("\n").trim();
        if (event.type === "session.error") {
          result = {
            ok: false,
            outcome: "error",
            reply,
            eventsSeen,
            error: describeSessionError(event),
          };
          break;
        }
        if (event.type === "session.status_terminated") {
          result = {
            ok: false,
            outcome: "terminated",
            reply,
            eventsSeen,
            error: "Session terminated before it became idle.",
          };
          break;
        }
        if (event.type === "session.status_idle") {
          result = idleOutcome(event, reply, eventsSeen);
          break;
        }
      }
    } catch (error) {
      if (!timedOut && !result) throw error;
    }

    if (!result) {
      result = timedOut
        ? {
            ok: false,
            outcome: "timeout",
            reply: replyParts.join("\n").trim(),
            eventsSeen,
            error: `Turn did not become idle within ${timeoutMs} ms.`,
          }
        : {
            ok: false,
            outcome: "terminated",
            reply: replyParts.join("\n").trim(),
            eventsSeen,
            error: "Event stream closed before the session became idle.",
          };
    }
    return result;
  } finally {
    clearTimeout(timer);
    stream.controller.abort();
  }
}

export async function verifyManagedAgents(
  options: ManagedAgentsVerificationOptions = {},
): Promise<ManagedAgentsVerificationResult> {
  const baseURL = normalizeManagedAgentsBaseURL(options.baseURL);
  const model = options.model?.trim() || MANAGED_AGENTS_DEFAULT_MODEL;
  const client =
    options.client ??
    createManagedAgentsClient({
      ...(options.apiKey ? { apiKey: options.apiKey } : {}),
      baseURL,
      ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
      ...(options.maxRetries === undefined ? {} : { maxRetries: options.maxRetries }),
    });
  const firstPrompt = options.firstPrompt ?? DEFAULT_FIRST_PROMPT;
  const followUpPrompt = options.followUpPrompt ?? DEFAULT_FOLLOW_UP_PROMPT;
  const expectedFollowUpText = options.expectedFollowUpText ?? DEFAULT_EXPECTED_FOLLOW_UP_TEXT;
  const turnTimeoutMs = options.turnTimeoutMs ?? DEFAULT_TURN_TIMEOUT_MS;

  const handle = await createManagedAgentSession(client, {
    ...(options.name ? { name: options.name } : {}),
    model,
  });

  const seenEventIds = new Set<string>();
  const firstTurn: ManagedAgentTurnResult & { prompt: string } = {
    prompt: firstPrompt,
    ...(await runManagedAgentTurn(client, handle.sessionId, firstPrompt, {
      timeoutMs: turnTimeoutMs,
      seenEventIds,
    })),
  };

  if (!firstTurn.ok) {
    return {
      ...handle,
      ok: false,
      baseURL,
      model,
      firstTurn,
      error: firstTurn.error ?? `First turn did not complete (${firstTurn.outcome}).`,
    };
  }

  const followUp: ManagedAgentTurnResult & { prompt: string } = {
    prompt: followUpPrompt,
    ...(await runManagedAgentTurn(client, handle.sessionId, followUpPrompt, {
      timeoutMs: turnTimeoutMs,
      seenEventIds,
    })),
  };

  const expected = expectedFollowUpText.trim();
  const missingExpected =
    Boolean(expected) && !followUp.reply.toLowerCase().includes(expected.toLowerCase());
  const error = !followUp.ok
    ? (followUp.error ?? `Follow-up turn did not complete (${followUp.outcome}).`)
    : missingExpected
      ? `Follow-up reply did not contain "${expected}".`
      : undefined;

  return {
    ...handle,
    ok: followUp.ok && !missingExpected,
    baseURL,
    model,
    firstTurn,
    followUp,
    ...(error ? { error } : {}),
  };
}