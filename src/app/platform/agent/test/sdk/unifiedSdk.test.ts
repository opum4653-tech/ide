/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  createLocalRunner,
  createRiskBasedConfirmationPolicy,
  createSdkTracer,
  createWorkspace,
  defineAgent,
  defineInputGuardrail,
  getBuiltinSubagent,
  listBuiltinSubagents,
  SdkAbortError,
  SdkError,
  SdkGuardrailError,
  SdkTimeoutError,
  SdkWorkspaceError,
  type SdkEvent,
} from "../../node/sdk/index";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("@app/sdk enterprise OpenHands-style SDK", () => {
  it("lists and resolves all 6 built-in @openai/agents-core subagents", () => {
    const names = listBuiltinSubagents();
    expect(names).toEqual(
      expect.arrayContaining(["browser", "search", "execution", "team", "orchestration", "handoff"]),
    );
    for (const name of names) {
      expect(getBuiltinSubagent(name).name).toBe(name);
    }
  });

  it("runs a real @openai/agents-core Agent with tracing spans and SdkEvents", async () => {
    const agent = defineAgent({
      name: "echo-agent",
      instructions: "Echo the prompt.",
    });
    const tracer = createSdkTracer();
    const seenKinds: string[] = [];
    const runner = createLocalRunner({
      sessionId: "sdk-test-session",
      tracer,
      confirmationPolicy: createRiskBasedConfirmationPolicy("high"),
      modelInvoker: async ({ prompt }) => ({ text: `ECHO:${prompt}`, inputTokens: 4, outputTokens: 2 }),
      onEvent: (event) => seenKinds.push(event.kind),
    });

    expect(runner.requiresConfirmation("high")).toBe(true);
    expect(runner.requiresConfirmation("low")).toBe(false);

    const res = await runner.run<string>(agent, "hello sdk");
    expect(res.sessionId).toBe("sdk-test-session");
    expect(res.finalOutput).toBe("ECHO:hello sdk");
    expect(res.durationMs).toBeGreaterThanOrEqual(0);
    expect(res.traceId).toBeTruthy();
    expect(seenKinds).toEqual(["statusUpdate", "message", "message", "statusUpdate"]);

    const spans = tracer.getSpans();
    expect(spans).toHaveLength(1);
    expect(spans[0]!.name).toBe("sdk.run");
    expect(spans[0]!.status).toBe("ok");
  });

  it("streams events via AsyncGenerator stream()", async () => {
    const agent = defineAgent({
      name: "stream-agent",
      instructions: "Reply concisely.",
    });
    const runner = createLocalRunner({
      modelInvoker: async ({ prompt }) => ({ text: `STREAM:${prompt}` }),
    });

    const events: SdkEvent[] = [];
    for await (const event of runner.stream(agent, "ping")) {
      events.push(event);
    }
    expect(events.map((e) => e.kind)).toEqual(["statusUpdate", "message", "message", "statusUpdate"]);
    const reply = events.find((e) => e.kind === "message" && e.role === "assistant");
    expect(reply && reply.kind === "message" ? reply.text : "").toBe("STREAM:ping");
  });

  it("throws typed SdkGuardrailError when input guardrail trips", async () => {
    const agent = defineAgent({
      name: "guarded-agent",
      instructions: "Answer safely.",
      inputGuardrails: [
        defineInputGuardrail("no-forbidden", (text) => ({
          blocked: text.includes("FORBIDDEN"),
          reason: "Forbidden token detected",
        })),
      ],
    });
    const tracer = createSdkTracer();
    const events: SdkEvent[] = [];
    const runner = createLocalRunner({
      tracer,
      modelInvoker: async () => ({ text: "should not execute" }),
      onEvent: (event) => events.push(event),
    });

    await expect(runner.run(agent, "this contains FORBIDDEN text")).rejects.toBeInstanceOf(SdkGuardrailError);
    const errEvent = events.find((e) => e.kind === "error");
    expect(errEvent && errEvent.kind === "error" ? errEvent.code : "").toBe("GUARDRAIL_TRIGGERED");
    expect(tracer.getSpans()[0]?.status).toBe("error");
  });

  it("throws typed SdkTimeoutError when run exceeds timeoutMs", async () => {
    const agent = defineAgent({
      name: "slow-agent",
      instructions: "Take too long.",
    });
    const runner = createLocalRunner({
      modelInvoker: async () => {
        await new Promise((r) => setTimeout(r, 200));
        return { text: "too late" };
      },
    });
    await expect(runner.run(agent, "wait", { timeoutMs: 25 })).rejects.toBeInstanceOf(SdkTimeoutError);
  });

  it("throws typed SdkAbortError on AbortSignal and SdkError after dispose()", async () => {
    const agent = defineAgent({
      name: "abort-agent",
      instructions: "Test abort.",
    });
    const runner = createLocalRunner({
      modelInvoker: async () => ({ text: "ok" }),
    });
    const ac = new AbortController();
    ac.abort();
    await expect(runner.run(agent, "hi", { signal: ac.signal })).rejects.toBeInstanceOf(SdkAbortError);

    runner.dispose();
    await expect(runner.run(agent, "hi")).rejects.toBeInstanceOf(SdkError);
  });

  it("throws typed SdkWorkspaceError on path escape in SdkWorkspace", () => {
    const dir = mkdtempSync(join(tmpdir(), "nin-sdk-ws-"));
    tempDirs.push(dir);
    const ws = createWorkspace(dir);

    ws.writeText("nested/hello.txt", "world");
    expect(ws.exists("nested/hello.txt")).toBe(true);
    expect(ws.readText("nested/hello.txt")).toBe("world");
    expect(() => ws.resolvePath("../outside.txt")).toThrow(SdkWorkspaceError);
  });
});
