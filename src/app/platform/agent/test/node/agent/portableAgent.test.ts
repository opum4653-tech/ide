/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, existsSync, rmSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AgentSlotRegistry,
  createMemoryStoragePort,
  createPortableAgentEngine,
  type AgentInitOutcome,
  type AgentPromptRequest,
  type AgentPromptResult,
  type IAgentRuntimeProvider,
  type NormalizedAgentEvent,
} from "../../../node/agent/index";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("@app/agent portable runtime", () => {
  it("runs standalone inside an external non-IDE host with zero UI rules or workspace dotfolders", async () => {
    const workspaceRoot = mkdtempSync(join(os.tmpdir(), "portable-fintech-host-"));
    tempDirs.push(workspaceRoot);

    const capturedRequests: Array<{
      systemPrompt: string;
      activeTools: readonly string[];
      thinkingLevel: string;
    }> = [];

    const storage = createMemoryStoragePort();
    const engine = createPortableAgentEngine({
      id: "fintechAuditAgent",
      name: "Fintech Reconciliation Agent",
      ports: {
        workspace: {
          getCwd: () => workspaceRoot,
          async readFile() {
            return "ledger: ok";
          },
          async writeFile() {},
        },
        storage,
        hostAddon: {
          identityTitle: "You are an external fintech ledger reconciliation agent.",
          extraToolNotes: ["- Cross-check ISO-4217 currency precision before settling balances."],
          fileLinkExample: "[ledger.ts](src/ledger.ts#L10)",
        },
      },
      async runModelTurn(req) {
        capturedRequests.push({
          systemPrompt: req.systemPrompt,
          activeTools: req.activeTools,
          thinkingLevel: req.thinkingLevel,
        });
        return {
          text: "Verified ledger with token sk-secretapikey1234567890abcdef and Authorization: Bearer tok123456",
          thinking: "Checked double-entry invariants thoroughly.",
          stopReason: "stop",
          usage: {
            uncachedInputTokens: 400,
            cachedTokens: 1600,
            outputTokens: 120,
            thinkingTokens: 310,
            totalTokens: 2120,
          },
        };
      },
    });

    const events: NormalizedAgentEvent[] = [];
    const unsubscribe = engine.subscribe((ev) => events.push(ev));

    const init = await engine.init({ cwd: workspaceRoot });
    expect(init.ok).toBe(true);
    expect(init.providerId).toBe("fintechAuditAgent");

    // 1. Read-only audit prompt preserves configured `xhigh` thinking while pruning edit tools.
    const reviewResult = await engine.sendPrompt({
      cwd: workspaceRoot,
      prompt: "/review ledger rounding rules without making edits",
      thinkingLevel: "xhigh",
      mode: "agent",
    });

    expect(reviewResult.ok).toBe(true);
    expect(reviewResult.text).toContain("[REDACTED_SECRET]");
    expect(reviewResult.text).not.toContain("sk-secretapikey1234567890abcdef");
    expect(reviewResult.text).not.toContain("tok123456");

    const firstReq = capturedRequests[0]!;
    expect(firstReq.thinkingLevel).toBe("xhigh");
    expect(firstReq.activeTools).toContain("read");
    expect(firstReq.activeTools).toContain("toolSearch");
    expect(firstReq.activeTools).not.toContain("edit");
    expect(firstReq.activeTools).not.toContain("write");
    expect(firstReq.systemPrompt).toContain("external fintech ledger reconciliation agent");
    expect(firstReq.systemPrompt).not.toContain("docs/uiRules.md");
    expect(firstReq.systemPrompt).not.toContain("browserAgent");

    // 2. Tasks store cleanly inside injected StoragePort without forcing .app/.ninide in workspaceRoot.
    const taskRes = await engine.tasks.manage({
      sessionId: reviewResult.sessionId,
      action: "set",
      items: [{ subject: "Verify settlement batch", status: "in_progress" }],
    });
    expect(taskRes.ok).toBe(true);
    expect(taskRes.tasks).toHaveLength(1);
    expect(existsSync(join(workspaceRoot, ".app"))).toBe(false);
    expect(existsSync(join(workspaceRoot, ".ninide"))).toBe(false);

    // 3. Fail-closed path traversal boundary.
    expect(() => engine.resolveSafePath("../../outside.txt")).toThrow(/escapes workspace root/i);
    expect(engine.resolveSafePath("src/ledger.ts")).toContain("ledger.ts");

    // 4. Telemetry and normalized event stream capture exact usage.
    expect(reviewResult.telemetry?.cacheHitRatio).toBe(0.8);
    expect(reviewResult.telemetry?.thinkingTokens).toBe(310);
    expect(events.some((e) => e.type === "status" && e.status === "finished")).toBe(true);
    expect(events.some((e) => e.type === "telemetry")).toBe(true);

    unsubscribe();
    await engine.dispose();
  });

  it("supports zero-agent idle state and hot-swapping between independent providers in AgentSlotRegistry", async () => {
    const slot = new AgentSlotRegistry();
    expect(slot.getActiveProvider()).toBeNull();
    expect(slot.getSnapshot().status).toBe("disabled");
    expect(slot.isBusy()).toBe(false);

    const disposeA = vi.fn(async () => {});
    const providerA: IAgentRuntimeProvider = {
      descriptor: {
        id: "providerAlpha",
        name: "Alpha Agent",
        version: "1.0.0",
        kind: "builtin",
        capabilities: { streaming: true, tools: true, subagents: false, reasoning: true },
      },
      async init(): Promise<AgentInitOutcome> {
        return { ok: true, providerId: "providerAlpha", authenticated: true };
      },
      dispose: disposeA,
      isBusy: () => false,
      getCwd: () => undefined,
      async listSessions() {
        return [];
      },
      async createSession(cwd: string) {
        return { ok: true, sessionId: `a-${cwd}` };
      },
      async sendPrompt(req: AgentPromptRequest): Promise<AgentPromptResult> {
        return { ok: true, sessionId: "a-1", text: `alpha:${req.prompt}` };
      },
      async cancel() {},
      subscribe() {
        return () => {};
      },
    };

    const providerB: IAgentRuntimeProvider = {
      descriptor: {
        id: "providerBeta",
        name: "External Vendor Agent",
        version: "2.0.0",
        kind: "external",
        capabilities: { streaming: false, tools: true, subagents: false, reasoning: false },
      },
      async init(): Promise<AgentInitOutcome> {
        return { ok: true, providerId: "providerBeta", authenticated: true };
      },
      async dispose() {},
      isBusy: () => false,
      getCwd: () => undefined,
      async listSessions() {
        return [];
      },
      async createSession(cwd: string) {
        return { ok: true, sessionId: `b-${cwd}` };
      },
      async sendPrompt(req: AgentPromptRequest): Promise<AgentPromptResult> {
        return { ok: true, sessionId: "b-1", text: `beta:${req.prompt}` };
      },
      async cancel() {},
      subscribe() {
        return () => {};
      },
    };

    slot.registerProvider(providerA.descriptor, () => providerA);
    slot.registerProvider(providerB.descriptor, () => providerB);
    expect(slot.listProviders()).toHaveLength(2);

    const mountedA = await slot.selectProvider("providerAlpha");
    expect(mountedA.status).toBe("ready");
    expect(mountedA.activeProviderId).toBe("providerAlpha");
    const outA = await slot.getActiveProvider()!.sendPrompt({ prompt: "hello" });
    expect(outA.text).toBe("alpha:hello");

    // Hot-swap cleanly to external provider B -> disposes provider A automatically.
    const mountedB = await slot.selectProvider("providerBeta");
    expect(disposeA).toHaveBeenCalledTimes(1);
    expect(mountedB.status).toBe("ready");
    expect(mountedB.activeProviderId).toBe("providerBeta");
    const outB = await slot.getActiveProvider()!.sendPrompt({ prompt: "hello" });
    expect(outB.text).toBe("beta:hello");

    // Detach back to zero-agent mode without crashing.
    const detached = await slot.selectProvider(null);
    expect(detached.status).toBe("disabled");
    expect(slot.getActiveProvider()).toBeNull();
  });

  it("parses usage.reasoning and distinguishes measured vs unavailable provider telemetry", async () => {
    const { TurnTelemetryTracker } = await import("../../../common/agent/telemetry");
    const tracker = new TurnTelemetryTracker();

    tracker.recordEvent("s-reasoning", { type: "agent_start" }, 1000);
    tracker.recordEvent("s-reasoning", { type: "turn_start" }, 1005);
    tracker.recordEvent(
      "s-reasoning",
      {
        type: "message_end",
        message: {
          role: "assistant",
          usage: {
            input: 120,
            cacheRead: 0,
            output: 45,
            reasoning: 88,
          },
        },
      },
      1400,
    );
    const measured = tracker.recordEvent("s-reasoning", { type: "agent_end" }, 1500);
    expect(measured?.thinkingTokens).toBe(88);
    expect(measured?.metricsSource).toBe("provider");
    expect(measured?.metricAvailability).toEqual({
      uncachedInputTokens: true,
      cachedTokens: true,
      cacheWriteTokens: false,
      outputTokens: true,
      thinkingTokens: true,
      totalTokens: true,
    });

    tracker.recordEvent("s-unmeasured", { type: "agent_start" }, 2000);
    const unavailable = tracker.recordEvent("s-unmeasured", { type: "agent_end" }, 2100);
    expect(unavailable?.totalTokens).toBe(0);
    expect(unavailable?.metricsSource).toBe("unavailable");
    expect(unavailable?.metricAvailability?.thinkingTokens).toBe(false);
  });
});
