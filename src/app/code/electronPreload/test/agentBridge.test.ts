/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";

import { createAgentBridge } from "../agentBridge";
import type {
  AgentBridgeEventChannel,
  AgentBridgeInvokeChannel,
  AgentBridgeTransport,
} from "@app/platform-agent/common";

describe("createAgentBridge", () => {
  it("routes calls through the injected transport with structured payloads", async () => {
    const calls: Array<{ channel: AgentBridgeInvokeChannel; args?: unknown }> = [];
    const listeners: AgentBridgeEventChannel[] = [];

    async function invoke<T = unknown>(
      channel: AgentBridgeInvokeChannel,
      args?: unknown,
    ): Promise<T> {
      calls.push({ channel, args });
      return undefined as T;
    }

    const transport: AgentBridgeTransport = {
      invoke,
      listen: (channel) => {
        listeners.push(channel);
        return () => undefined;
      },
    };
    const bridge = createAgentBridge(transport);

    await bridge.init("C:\\workspace", { traceId: "trace-init" });
    await bridge.prompt("inspect the project", "session-1", { traceId: "trace-prompt" });
    bridge.onAgentEvent(() => undefined);

    expect(calls).toEqual([
      { channel: "agent:init", args: { cwd: "C:\\workspace", traceId: "trace-init" } },
      {
        channel: "agent:prompt",
        args: { text: "inspect the project", sessionId: "session-1", traceId: "trace-prompt" },
      },
    ]);
    expect(listeners).toEqual(["app://agent-event"]);
  });

  it("preserves transport failures", async () => {
    const expected = new Error("IPC unavailable");
    const invoke: AgentBridgeTransport["invoke"] = async () => {
      throw expected;
    };
    const bridge = createAgentBridge({
      invoke,
      listen: () => () => undefined,
    });

    await expect(bridge.dispose()).rejects.toBe(expected);
  });

  it("rejects malformed renderer arguments before invoking IPC", () => {
    const calls: Array<{ channel: AgentBridgeInvokeChannel; args?: unknown }> = [];
    const bridge = createAgentBridge({
      invoke: async (channel, args) => {
        calls.push({ channel, args });
        return undefined as never;
      },
      listen: () => () => undefined,
    });

    expect(() => bridge.prompt("   ")).toThrow("prompt must be a non-empty string");
    expect(() => bridge.setModel("   ")).toThrow("modelId must be a non-empty string");
    expect(() => bridge.eventLog({ limit: 9999 })).toThrow(
      "limit must be an integer between 1 and 2000",
    );
    expect(() => bridge.brainGoalCreate?.("   ")).toThrow("objective must be a non-empty string");
    expect(calls).toEqual([]);
  });

  it("routes brain goal and OM bridge channels cleanly", async () => {
    const calls: Array<{ channel: AgentBridgeInvokeChannel; args?: unknown }> = [];
    const bridge = createAgentBridge({
      invoke: async (channel, args) => {
        calls.push({ channel, args });
        return null as never;
      },
      listen: () => () => undefined,
    });

    await bridge.brainGoalCreate?.("Ship Brain", { threadId: "t1", maxRuns: 10 });
    await bridge.brainOmProgress?.("t1");
    expect(calls).toEqual([
      { channel: "agent:brain-goal-create", args: { objective: "Ship Brain", threadId: "t1", maxRuns: 10 } },
      { channel: "agent:brain-om-progress", args: { threadId: "t1" } },
    ]);
  });
});
