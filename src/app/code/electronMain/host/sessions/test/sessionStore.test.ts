/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createDefaultAgentHostState } from "../../../../../platform/agent/node/host/core/defaultState";
import { deleteSession, installSessionStore, loadSession } from "../sessionStore";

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
      ninsorAgentSessionDir: (cwd) => cwd,
      emitPluginEvent: vi.fn(),
      emitRendererEvent,
      enqueueLifecycle: async (op) => op(),
      initialize,
      rebindSession,
      dispose: async () => undefined,
      lifecycleAppendQueues: new Map(),
      listAllNinsorSessions: async () => [
        { id: "sess-hist", path: "/tmp/sess-hist.jsonl", cwd: "/repo/a" },
      ],
      persistedSessionPath: async () => "/tmp/sess-hist.jsonl",
      ninsorAgentRuntimeCoordinator: { reload: async () => undefined },
    });

    await loadSession("sess-hist", "/repo/a");

    expect(rebindSession).toHaveBeenCalledTimes(1);
    expect(rebindSession).toHaveBeenCalledWith("/tmp/sess-hist.jsonl", "/repo/a");
    expect(initialize).not.toHaveBeenCalled();
    expect(emitRendererEvent).not.toHaveBeenCalled();
  });

  it("deleteSession unlinks persisted file across listAllNinsorSessions and detaches from workspaceRegistry", async () => {
    const dir = mkdtempSync(join(tmpdir(), "app-del-test-"));
    const sessionFile = join(dir, "sess-del.jsonl");
    writeFileSync(sessionFile, '{"type":"session","id":"sess-del"}\n', "utf8");

    const detachSession = vi.fn(async () => undefined);
    const archiveSession = vi.fn(async () => []);
    const state = createDefaultAgentHostState();
    state.context = new Map<string, unknown>([
      [
        "workspaceRegistry",
        {
          list: () => [{ sessionIds: ["sess-del"], detachSession }],
          archiveSession,
        },
      ],
    ]) as unknown as typeof state.context;

    installSessionStore({
      state,
      ninsorAgentSessionDir: () => dir,
      emitPluginEvent: vi.fn(),
      emitRendererEvent: vi.fn(),
      enqueueLifecycle: async (op) => op(),
      initialize: async () => undefined,
      rebindSession: async () => undefined,
      dispose: async () => undefined,
      lifecycleAppendQueues: new Map(),
      listAllNinsorSessions: async () => [
        { id: "sess-del", path: sessionFile, cwd: "/other/cwd" },
      ],
      persistedSessionPath: async () => sessionFile,
      ninsorAgentRuntimeCoordinator: { reload: async () => undefined },
    });

    const result = await deleteSession("sess-del", "");
    expect(result.ok).toBe(true);
    expect(existsSync(sessionFile)).toBe(false);
    expect(detachSession).toHaveBeenCalledWith("sess-del");
    expect(archiveSession).toHaveBeenCalledWith("sess-del", false);
    rmSync(dir, { recursive: true, force: true });
  });
});
