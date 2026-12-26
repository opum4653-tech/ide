/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  AgentConversation,
  ALWAYS_CONFIRM_POLICY,
  classifyToolSecurityRisk,
  ConversationStats,
  createRiskBasedConfirmationPolicy,
  extractActionSummary,
  extractToolNameBase,
  hasOwnSummaryProperty,
  isRiskierThan,
  mapHarnessFrameToSdkEvent,
  NEVER_CONFIRM_POLICY,
  normalizeToolArgumentsAgainstSchema,
  shouldConfirmAction,
  SseFrameBuffer,
  withOptionalSummarySchema,
} from "../../node/sdk/index";

describe("@app/sdk OpenHands-aligned modules", () => {
  let tempRoot: string | null = null;

  afterEach(() => {
    if (tempRoot) {
      rmSync(tempRoot, { recursive: true, force: true });
      tempRoot = null;
    }
  });

  it("injects optional summary schema without shadowing a tool's own summary parameter", () => {
    const readSchema = {
      type: "object",
      properties: {
        path: { type: "string" },
        offset: { type: "number" },
        limit: { type: "number" },
      },
      required: ["path"],
    };
    expect(hasOwnSummaryProperty(readSchema)).toBe(false);
    const enhanced = withOptionalSummarySchema(readSchema);
    expect(enhanced.properties).toHaveProperty("summary");
    expect(readSchema.properties).not.toHaveProperty("summary");

    const extracted = extractActionSummary(
      "read",
      { path: "src/app.ts", offset: 10, summary: "Read app entrypoint" },
      false,
    );
    expect(extracted).toEqual({ summary: "Read app entrypoint", fromModel: true });

    const fallback = extractActionSummary("read", { path: "src/app.ts", offset: 101, limit: 100 }, false);
    expect(fallback).toEqual({ summary: "read: src/app.ts #L101-200", fromModel: false });

    const ticketSchema = {
      type: "object",
      properties: { summary: { type: "string" }, description: { type: "string" } },
    };
    expect(hasOwnSummaryProperty(ticketSchema)).toBe(true);
    expect(withOptionalSummarySchema(ticketSchema)).toBe(ticketSchema);
    const argsWithOwnSummary: Record<string, unknown> = { summary: "Bug #42", description: "Fix crash" };
    const own = extractActionSummary("createIssue", argsWithOwnSummary, true);
    expect(own.summary).toBe("Bug #42");
    expect(argsWithOwnSummary.summary).toBe("Bug #42");
  });

  it("heals malformed tool arguments, control chars, chunked strings, and XML tails", () => {
    const schema = {
      type: "object",
      properties: {
        paths: { type: "array", items: { type: "string" } },
        content: { type: "string" },
        recursive: { type: "boolean" },
        depth: { type: "number" },
      },
    };
    const healed = normalizeToolArgumentsAgainstSchema(
      {
        paths: "[\"a.ts\", \"b.ts\"]</parameter>",
        content: ["line1", "line2</arg_value>"],
        recursive: "true",
        depth: "3",
      },
      schema,
    );
    expect(healed).toEqual({
      paths: ["a.ts", "b.ts"],
      content: "line1\nline2",
      recursive: true,
      depth: 3,
    });
    expect(extractToolNameBase("bash: ls</invoke>")).toBe("bash");
  });

  it("evaluates security risk ranking and confirmation policies accurately", () => {
    expect(isRiskierThan("high", "medium")).toBe(true);
    expect(isRiskierThan("low", "medium")).toBe(false);
    expect(shouldConfirmAction(ALWAYS_CONFIRM_POLICY, "low")).toBe(true);
    expect(shouldConfirmAction(NEVER_CONFIRM_POLICY, "high")).toBe(false);

    const policy = createRiskBasedConfirmationPolicy("medium", true);
    expect(shouldConfirmAction(policy, "low")).toBe(false);
    expect(shouldConfirmAction(policy, "medium")).toBe(true);
    expect(shouldConfirmAction(policy, "high")).toBe(true);
    expect(shouldConfirmAction(policy, "unknown")).toBe(true);

    expect(classifyToolSecurityRisk("fsTrash", "destructive").risk).toBe("high");
    expect(classifyToolSecurityRisk("bash", "exec", { command: "rm -rf build" }).risk).toBe("high");
    expect(classifyToolSecurityRisk("read", "readonly").risk).toBe("low");
  });

  it("parses Harness SSE chunks, maps events, and tracks conversation stats + trajectory", async () => {
    tempRoot = mkdtempSync(join(tmpdir(), "ninsor-sdk-conv-"));
    const traceFile = join(tempRoot, "trace.jsonl");
    const conv = new AgentConversation(
      {
        baseUrl: "http://127.0.0.1:52000",
        token: "tok",
        request: async <T = unknown>(method: string) => ({
          type: "server-response" as const,
          rpcId: "1",
          result: { method } as T,
        }),
      },
      { sessionId: "s1", confirmationPolicy: createRiskBasedConfirmationPolicy("high"), trajectoryPath: traceFile },
    );

    const buffer = new SseFrameBuffer();
    const frames = buffer.push(
      `data: ${JSON.stringify({
        type: "server-request",
        rpcId: "ev1",
        sequence: 1,
        payload: { type: "session/event", sessionId: "s1", sequence: 1, event: { type: "agent_start" } },
      })}\n\ndata: ${JSON.stringify({
        type: "server-request",
        rpcId: "ev2",
        sequence: 2,
        payload: {
          type: "session/event",
          sessionId: "s1",
          sequence: 2,
          event: { type: "critic_result", passed: true, score: 0.92, summary: "All checks green", missingChecks: [] },
        },
      })}\n\ndata: ${JSON.stringify({
        type: "server-request",
        rpcId: "ev3",
        sequence: 3,
        payload: { type: "session/event", sessionId: "s1", sequence: 3, event: { type: "agent_end" } },
      })}\n\n`,
    );

    const seenKinds: string[] = [];
    conv.onEvent((ev) => seenKinds.push(ev.kind));
    for (const f of frames) {
      const mapped = mapHarnessFrameToSdkEvent(f);
      if (mapped) conv.handleIncomingEvent(mapped);
    }

    const focusMapped = mapHarnessFrameToSdkEvent({
      type: "server-request",
      rpcId: "ev-focus",
      sequence: 2,
      payload: {
        type: "session/event",
        sessionId: "s1",
        sequence: 2,
        event: { type: "tool_execution_start", toolName: "setFocus", args: { focus: "Auditing SDK events" } },
      },
    });
    expect(focusMapped).toMatchObject({ kind: "focusUpdate", focus: "Auditing SDK events" });

    expect(seenKinds).toEqual(["statusUpdate", "criticResult", "statusUpdate"]);
    expect(await conv.waitForSettled(100)).toBe("finished");
    const jsonl = readFileSync(traceFile, "utf8").trim().split("\n");
    expect(jsonl).toHaveLength(3);

    const stats = new ConversationStats();
    stats.record("main", { modelName: "deepseek-chat", inputTokens: 100, outputTokens: 40, latencyMs: 300 });
    stats.record("critic", { modelName: "deepseek-chat", inputTokens: 50, outputTokens: 10, latencyMs: 120 });
    expect(stats.getCombinedMetrics().getSnapshot()).toMatchObject({
      modelName: "deepseek-chat",
      inputTokens: 150,
      outputTokens: 50,
      requests: 2,
      averageLatencyMs: 210,
    });
  });
});
