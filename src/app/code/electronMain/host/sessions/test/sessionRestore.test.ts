/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { invalidateSessionsCache } from "../../../../../platform/agent/node/host/core/cache";
import { createDefaultAgentHostState } from "../../../../../platform/agent/node/host/core/defaultState";
import { installNinsorRuntimeFactories, listAllNinsorSessions } from "../../plugins/ninsorAgentRuntimeFactories";
import { __resetSessionSwapForTest, installSessionSwap, newSession } from "../sessionSwap";

describe("session restart restoration discovery", () => {
  const tempRoots: string[] = [];
  const prevAppAgentDir = process.env.APP_AGENT_DIR;

  afterEach(() => {
    __resetSessionSwapForTest();
    invalidateSessionsCache();
    if (prevAppAgentDir === undefined) delete process.env.APP_AGENT_DIR;
    else process.env.APP_AGENT_DIR = prevAppAgentDir;
    while (tempRoots.length > 0) {
      const dir = tempRoots.pop()!;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("discovers persisted project transcripts under projects/*/agent-transcripts across restarts", async () => {
    const root = mkdtempSync(join(tmpdir(), "ninsor-restore-"));
    tempRoots.push(root);
    const agentDir = join(root, "runtime");
    const transcriptDir = join(root, "projects", "demo-proj", "agent-transcripts");
    mkdirSync(agentDir, { recursive: true });
    mkdirSync(transcriptDir, { recursive: true });

    const sessionId = "01a2557f-0000-7000-8000-000000000001";
    const sessionFile = join(transcriptDir, `2026-12-08T12-00-00-000Z_${sessionId}.jsonl`);
    writeFileSync(
      sessionFile,
      [
        JSON.stringify({
          type: "session",
          version: 3,
          id: sessionId,
          timestamp: "2026-12-08T12:00:00.000Z",
          cwd: "C:/demo/proj",
        }),
        JSON.stringify({
          type: "message",
          id: "u1",
          parentId: null,
          timestamp: "2026-12-08T12:00:01.000Z",
          message: { role: "user", content: [{ type: "text", text: "hello after restart" }], timestamp: 1700000001000 },
        }),
      ].join("\n") + "\n",
      "utf8",
    );

    process.env.APP_AGENT_DIR = agentDir;
    invalidateSessionsCache();
    installNinsorRuntimeFactories({
      state: createDefaultAgentHostState(),
      ninsorAgentHome: () => agentDir,
      getSession: () => null,
      getModel: () => null,
      prompt: async () => undefined,
      abort: async () => undefined,
      setModel: async () => undefined,
      setThinkingLevel: async () => undefined,
      promptContent: async () => undefined,
      onEvent: () => undefined,
    });

    const listed = await listAllNinsorSessions();
    const match = listed.find((s) => s.id === sessionId);
    expect(match).toBeDefined();
    expect(match?.path).toBe(sessionFile);
    expect(match?.cwd).toBe("C:/demo/proj");
  });

  it("serializes concurrent newSession calls so parallel split panes receive distinct sessionIds", async () => {
    const root = mkdtempSync(join(tmpdir(), "ninsor-swap-"));
    tempRoots.push(root);
    const sessionsDir = join(root, "sessions");
    mkdirSync(sessionsDir, { recursive: true });

    const hostState = createDefaultAgentHostState();
    let seq = 0;
    installSessionSwap({
      state: hostState,
      initialize: async () => undefined,
      ninsorAgentSessionDir: () => sessionsDir,
      rebindSession: async (sessionPath) => {
        const id = `sess-${++seq}`;
        await new Promise((r) => setTimeout(r, 15));
        hostState.session = {
          sessionId: id,
          sessionFile: sessionPath,
          sessionManager: { appendCustomEntry: () => undefined },
        } as never;
      },
      persistNinsorSessionHeader: async () => {
        await new Promise((r) => setTimeout(r, 20));
      },
      setModel: async () => undefined,
    });

    const [a, b] = await Promise.all([newSession(root), newSession(root)]);
    expect(a.sessionId).toBe("sess-1");
    expect(b.sessionId).toBe("sess-2");
    expect(a.sessionId).not.toBe(b.sessionId);
  });
});
