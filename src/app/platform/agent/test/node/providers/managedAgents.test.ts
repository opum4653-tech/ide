/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it, vi } from "vitest";
import {
  MANAGED_AGENTS_BASE_URL,
  createManagedAgentSession,
  normalizeManagedAgentsBaseURL,
  resolveManagedAgentsApiKey,
  runManagedAgentTurn,
  verifyManagedAgents,
} from "../../../node/providers/managedAgents";

function createEventStream(events: Array<Record<string, unknown>>) {
  const controller = new AbortController();
  return {
    controller,
    async *[Symbol.asyncIterator]() {
      for (const event of events) {
        if (controller.signal.aborted) return;
        yield event;
      }
    },
  };
}

function agentMessage(id: string, text: string) {
  return { id, processed_at: "2026-12-20T00:00:00Z", type: "agent.message", content: [{ type: "text", text }] };
}

function idle(id: string, stopReason: string) {
  return {
    id,
    processed_at: "2026-12-20T00:00:01Z",
    type: "session.status_idle",
    stop_reason: { type: stopReason },
  };
}

function createFakeClient(streams: Array<ReturnType<typeof createEventStream>>) {
  let streamIndex = 0;
  const sentPrompts: string[] = [];
  const sentSessionIds: string[] = [];
  const client = {
    beta: {
      environments: { create: vi.fn(async () => ({ id: "env_test" })) },
      agents: { create: vi.fn(async () => ({ id: "agent_test" })) },
      sessions: {
        create: vi.fn(async () => ({ id: "sesn_test" })),
        events: {
          stream: vi.fn(async () => streams[streamIndex++]),
          send: vi.fn(
            async (
              sessionId: string,
              params: { events: Array<{ content: Array<{ text: string }> }> },
            ) => {
              sentSessionIds.push(sessionId);
              sentPrompts.push(params.events[0]?.content[0]?.text ?? "");
              return { data: [] };
            },
          ),
        },
      },
    },
  } as unknown as Anthropic;
  return { client, sentPrompts, sentSessionIds };
}

describe("managed agents integration", () => {
  it("uses the camelRun base URL without /v1", () => {
    expect(MANAGED_AGENTS_BASE_URL).toBe("https://run.camelai.com/anthropic");
    expect(normalizeManagedAgentsBaseURL()).toBe("https://run.camelai.com/anthropic");
    expect(normalizeManagedAgentsBaseURL("https://run.camelai.com/anthropic/v1/")).toBe(
      "https://run.camelai.com/anthropic",
    );
  });

  it("reads the server-only tenant key from the environment", () => {
    expect(resolveManagedAgentsApiKey({ CAMELRUN_API_KEY: " example-tenant-key " })).toBe("example-tenant-key");
    expect(resolveManagedAgentsApiKey({ CAMELRUN_API_KEY: "   " })).toBeUndefined();
    expect(resolveManagedAgentsApiKey({})).toBeUndefined();
  });

  it("creates a cloud environment, an agent, and a session", async () => {
    const { client } = createFakeClient([]);
    const handle = await createManagedAgentSession(client);
    expect(handle).toEqual({
      environmentId: "env_test",
      agentId: "agent_test",
      sessionId: "sesn_test",
    });
    expect(client.beta.environments.create).toHaveBeenCalledWith({
      name: "Durable Agent environment",
      config: { type: "cloud" },
    });
    expect(client.beta.sessions.create).toHaveBeenCalledWith({
      agent: "agent_test",
      environment_id: "env_test",
    });
  });

  it("requires an agent message and an idle end_turn outcome", async () => {
    const { client, sentPrompts } = createFakeClient([
      createEventStream([agentMessage("evt_1", "hello there"), idle("evt_2", "end_turn")]),
    ]);
    const result = await runManagedAgentTurn(client, "sesn_test", "say hello");
    expect(sentPrompts).toEqual(["say hello"]);
    expect(result).toMatchObject({ ok: true, outcome: "completed", reply: "hello there", eventsSeen: 2 });

    const missingMessage = createFakeClient([createEventStream([idle("evt_3", "end_turn")])]);
    await expect(runManagedAgentTurn(missingMessage.client, "sesn_test", "say hello")).resolves.toMatchObject({
      ok: false,
      outcome: "completed",
      error: "Turn ended without an agent message.",
    });

    const requiresAction = createFakeClient([
      createEventStream([agentMessage("evt_4", "booking"), idle("evt_5", "requires_action")]),
    ]);
    await expect(runManagedAgentTurn(requiresAction.client, "sesn_test", "book")).resolves.toMatchObject({
      ok: false,
      outcome: "requires_action",
    });

    const sessionError = createFakeClient([
      createEventStream([
        {
          id: "evt_6",
          processed_at: "2026-12-20T00:00:00Z",
          type: "session.error",
          error: { type: "model_request_failed", message: "upstream failed" },
        },
      ]),
    ]);
    await expect(runManagedAgentTurn(sessionError.client, "sesn_test", "fail")).resolves.toMatchObject({
      ok: false,
      outcome: "error",
      error: "model_request_failed: upstream failed",
    });
  });

  it("ignores replayed events on a follow-up stream", async () => {
    const { client } = createFakeClient([
      createEventStream([
        agentMessage("evt_old", "old reply"),
        idle("evt_old_idle", "end_turn"),
        agentMessage("evt_new", "new reply"),
        idle("evt_new_idle", "end_turn"),
      ]),
    ]);
    const seenEventIds = new Set(["evt_old", "evt_old_idle"]);
    const result = await runManagedAgentTurn(client, "sesn_test", "follow up", { seenEventIds });
    expect(result).toMatchObject({ ok: true, outcome: "completed", reply: "new reply", eventsSeen: 2 });
  });

  it("verifies a test reply and a follow-up in the same session", async () => {
    const { client, sentPrompts, sentSessionIds } = createFakeClient([
      createEventStream([agentMessage("evt_1", "ready"), idle("evt_2", "end_turn")]),
      createEventStream([agentMessage("evt_3", "MANGO"), idle("evt_4", "end_turn")]),
    ]);
    const result = await verifyManagedAgents({ client });
    expect(result.ok).toBe(true);
    expect(result.sessionId).toBe("sesn_test");
    expect(sentPrompts).toHaveLength(2);
    expect(sentSessionIds).toHaveLength(2);
    expect(new Set(sentSessionIds)).toEqual(new Set(["sesn_test"]));
    expect(result.firstTurn).toMatchObject({ ok: true, reply: "ready" });
    expect(result.followUp).toMatchObject({ ok: true, reply: "MANGO" });
  });

  it("fails verification when the follow-up loses session context", async () => {
    const { client, sentPrompts } = createFakeClient([
      createEventStream([agentMessage("evt_1", "ready"), idle("evt_2", "end_turn")]),
      createEventStream([agentMessage("evt_3", "banana"), idle("evt_4", "end_turn")]),
    ]);
    const result = await verifyManagedAgents({ client });
    expect(sentPrompts).toHaveLength(2);
    expect(result.ok).toBe(false);
    expect(result.error).toContain("MANGO");
  });
});

function sentPromptCount(values: string[]): number {
  return values.length;
}