/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it, vi } from "vitest";
import { createDefaultAgentHostState } from "../mainAgent/core/defaultState";
import { installSessionStore, loadSession } from "./sessionStore";

describe("hostModules sessionStore loadSession", () => {
  it("rebinds the persisted session without replaying historical stream updates or completions", async () => {
    const state = createDefaultAgentHostState();
    const entries = [
      { type: "message", id: "m1", message: { role: "user", content: [{ type: "text", text: "previous prompt" }] } },
      {
        type: "message",
        id: "m2",
        message: {
          role: "assistant",
          stopReason: "toolUse",
          content: [
            { type: "thinking", thinking: "prior thinking" },
            { type: "toolCall", toolCall: { id: "tc1", name: "read", arguments: {} } },
            { type: "text", text: "finished reply" },
          ],
        },
      },
      {
        type: "message",
        id: "m3",
        message: {
          role: "assistant",
          stopReason: "error",
          content: [{ type: "thinking", thinking: "trailing error thinking" }],
        },
      },
    ];
    state.session = {
      sessionId: "sess-hist",
      sessionManager: {
        getEntries: () => entries,
      },
    } as unknown as typeof state.session;

    const emitRendererEvent = vi.fn();
    const rebindSession = vi.fn(async () => undefined);
    const initialize = vi.fn(async () => undefined);

    installSessionStore({
      state,
      piSessionDir: (cwd) => cwd,
      emitPluginEvent: vi.fn(),
      emitRendererEvent,
      enqueueLifecycle: async (op) => op(),
      initialize,
      rebindSession,
      dispose: async () => undefined,
      lifecycleAppendQueues: new Map(),
      listAllPiSessions: async () => [
        { id: "sess-hist", path: "/tmp/sess-hist.jsonl", cwd: "/repo/a" },
      ],
      persistedSessionPath: async () => "/tmp/sess-hist.jsonl",
      piRuntimeCoordinator: { reload: async () => undefined },
    });

    await loadSession("sess-hist", "/repo/a");

    expect(rebindSession).toHaveBeenCalledTimes(1);
    expect(rebindSession).toHaveBeenCalledWith("/tmp/sess-hist.jsonl", "/repo/a");
    expect(initialize).not.toHaveBeenCalled();
    expect(emitRendererEvent).not.toHaveBeenCalled();
  });
});
