/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it, vi } from "vitest";
import { resolveDisabledAgentInitResult } from "@app/platform-agent/common";
import { MainAgentSlotManager } from "../slotManager";

describe("Main Software Swappable Agent Slot Isolation", () => {
  it("boots cleanly in standalone zero-agent mode without crashing or loading agent internals", async () => {
    const manager = new MainAgentSlotManager();
    const sentEvents: Array<{ channel: string; payload: unknown }> = [];
    manager.setRendererEventSender((channel, payload) => {
      sentEvents.push({ channel, payload });
    });

    const bootSnap = await manager.bootDefault({ agentDisabled: true });
    expect(bootSnap.activeProviderId).toBeNull();
    expect(bootSnap.status).toBe("disabled");
    expect(manager.hasActiveProvider()).toBe(false);
    expect(manager.hasBuiltinActive()).toBe(false);
    expect(manager.isBusy()).toBe(false);
    expect(manager.getActiveCwd()).toBeUndefined();

    const initOutcome = await manager.initActive({ cwd: "C:/workspace" });
    expect(initOutcome.ok).toBe(true);
    expect(initOutcome.noAgentActive).toBe(true);
    expect(initOutcome.providerId).toBeNull();

    const ipcInit = resolveDisabledAgentInitResult("C:/workspace");
    expect(ipcInit.ok).toBe(true);
    expect(ipcInit.noAgentActive).toBe(true);
    expect(ipcInit.providerId).toBeNull();

    const promptFallback = await manager.sendSlotPrompt({ prompt: "hello" });
    expect(promptFallback.ok).toBe(false);
    expect(promptFallback.error).toMatch(/No AI agent is active/i);
    expect(sentEvents.some((e) => e.channel === "app://agent-slot-event")).toBe(true);
  });

  it("hot-swaps to an external agent provider, forwards normalized events, and detaches cleanly", async () => {
    const manager = new MainAgentSlotManager();
    const forwarded: unknown[] = [];
    manager.setRendererEventSender((channel, payload) => {
      if (channel === "app://agent-slot-event") forwarded.push(payload);
    });

    const disposeExternal = vi.fn(async () => {});
    manager.registerExternalProvider(
      {
        id: "externalVendor",
        name: "External Vendor Agent",
        version: "0.2.0",
        kind: "external",
        capabilities: { streaming: false, tools: true, subagents: false, reasoning: true },
      },
      () => ({
        descriptor: {
          id: "externalVendor",
          name: "External Vendor Agent",
          version: "0.2.0",
          kind: "external",
          capabilities: { streaming: false, tools: true, subagents: false, reasoning: true },
        },
        async init(opts) {
          return {
            ok: true,
            providerId: "externalVendor",
            providerName: "External Vendor Agent",
            cwd: opts?.cwd ?? "C:/ext-workspace",
            authenticated: true,
          };
        },
        dispose: disposeExternal,
        isBusy: () => false,
        getCwd: () => "C:/ext-workspace",
        async listSessions() {
          return [{ sessionId: "ext-1", cwd: "C:/ext-workspace", title: "External Session" }];
        },
        async createSession(cwd) {
          return { ok: true, sessionId: `ext-${cwd}` };
        },
        async sendPrompt(req) {
          return { ok: true, sessionId: "ext-1", text: `swapped:${req.prompt}` };
        },
        async cancel() {},
        subscribe() {
          return () => {};
        },
      }),
    );

    const providers = manager.listProviders();
    expect(providers.some((p) => p.id === "builtin")).toBe(true);
    expect(providers.some((p) => p.id === "externalVendor")).toBe(true);

    const snap = await manager.selectProvider("externalVendor");
    expect(snap.activeProviderId).toBe("externalVendor");
    expect(snap.status).toBe("ready");
    expect(manager.getActiveCwd()).toBe("C:/ext-workspace");
    expect(manager.hasBuiltinActive()).toBe(false);

    const initOut = await manager.initActive({ cwd: "C:/ext-workspace" });
    expect(initOut.ok).toBe(true);
    expect(initOut.providerId).toBe("externalVendor");

    const promptRes = await manager.sendSlotPrompt({ prompt: "run check" });
    expect(promptRes.ok).toBe(true);
    expect(promptRes.text).toBe("swapped:run check");

    const detached = await manager.selectProvider(null);
    expect(disposeExternal).toHaveBeenCalledTimes(1);
    expect(detached.status).toBe("disabled");
    expect(detached.activeProviderId).toBeNull();
    expect(forwarded.length).toBeGreaterThanOrEqual(2);
  });
});
