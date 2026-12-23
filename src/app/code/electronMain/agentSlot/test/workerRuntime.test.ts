/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AgentWorkerClient } from "../workerClient";
import { createWorkerAgentHostProxy } from "../workerAgentProxy";
import { sanitizeForWorkerClone, type WorkerPortLike } from "../workerEntry";
import {
  createEmptyWorkerStateMirror,
  type MainToWorkerMessage,
  type WorkerToMainMessage,
} from "../workerProtocol";
import { createHostLogger, hostDispatched, hostReceived } from "../../../../../../packages/agents/main/src/agentHostLog";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

class MockUtilityProcess extends EventEmitter {
  readonly pid = 42424;
  readonly stdout = null;
  readonly stderr = null;
  killed = false;
  readonly postedToWorker: MainToWorkerMessage[] = [];

  postMessage(message: unknown): void {
    this.postedToWorker.push(message as MainToWorkerMessage);
    this.emit("toWorker", message);
  }

  kill(): boolean {
    this.killed = true;
    this.emit("exit", 0);
    return true;
  }

  emitFromWorker(message: WorkerToMainMessage): void {
    this.emit("message", message);
  }

  crash(code = 1): void {
    this.emit("exit", code);
  }
}

describe("Agent Worker Process Client & Protocol", () => {
  const dirs: string[] = [];

  afterEach(() => {
    vi.restoreAllMocks();
    while (dirs.length > 0) {
      rmSync(dirs.pop()!, { recursive: true, force: true });
    }
  });

  it("completes RPC roundtrips, updates state mirror, forwards AbortSignal, and shuts down cleanly", async () => {
    const proc = new MockUtilityProcess();
    const client = new AgentWorkerClient(() => {
      queueMicrotask(() => {
        const initialState = createEmptyWorkerStateMirror();
        initialState.cwd = "C:/workspace-a";
        initialState.initialized = true;
        initialState.tools = [{ name: "read" }];
        proc.emitFromWorker({ kind: "ready", state: initialState });
      });
      return proc;
    });

    proc.on("toWorker", (msg: MainToWorkerMessage) => {
      if (msg.kind === "invoke" && msg.method === "listSessions") {
        const updated = createEmptyWorkerStateMirror();
        updated.cwd = "C:/workspace-a";
        updated.initialized = true;
        updated.session = { sessionId: "sess-1", cwd: "C:/workspace-a", isStreaming: false };
        updated.loadedSessionIds = ["sess-1"];
        updated.tools = [{ name: "read" }];
        proc.emitFromWorker({
          kind: "resolve",
          id: msg.id,
          ok: true,
          value: [{ sessionId: "sess-1", cwd: "C:/workspace-a" }],
          state: updated,
        });
      }
      if (msg.kind === "invoke" && msg.method === "prompt") {
        const abortListener = (abortMsg: MainToWorkerMessage) => {
          if (abortMsg.kind === "invoke" && abortMsg.method === "__abortCall" && abortMsg.args[0] === msg.id) {
            proc.off("toWorker", abortListener);
            proc.emitFromWorker({
              kind: "resolve",
              id: msg.id,
              ok: false,
              error: "Aborted",
              code: "ABORT_ERR",
            });
          }
        };
        proc.on("toWorker", abortListener);
      }
      if (msg.kind === "shutdown") {
        queueMicrotask(() => proc.emit("exit", 0));
      }
    });

    const proxy = createWorkerAgentHostProxy(client);
    const sessions = await proxy.listSessions("C:/workspace-a");
    expect(sessions).toHaveLength(1);
    expect(proxy.getCwd()).toBe("C:/workspace-a");
    expect(proxy.getSession("sess-1")?.sessionId).toBe("sess-1");
    expect(proxy.listTools()).toEqual([{ name: "read" }]);

    const ac = new AbortController();
    const promptPromise = proxy.prompt("run long task", { signal: ac.signal });
    setTimeout(() => ac.abort(), 10);
    await expect(promptPromise).rejects.toThrow("Aborted");

    await client.dispose();
    expect(client.isRunning()).toBe(false);
    expect(proxy.getSession()).toBeNull();
  });

  it("rejects in-flight RPCs on unexpected worker crash and recovers cleanly on next call", async () => {
    let spawnCount = 0;
    const procs: MockUtilityProcess[] = [];

    const client = new AgentWorkerClient(() => {
      spawnCount += 1;
      const proc = new MockUtilityProcess();
      procs.push(proc);
      queueMicrotask(() => {
        const state = createEmptyWorkerStateMirror();
        state.cwd = `C:/ws-${spawnCount}`;
        state.initialized = true;
        proc.emitFromWorker({ kind: "ready", state });
      });
      if (spawnCount === 1) {
        proc.on("toWorker", (msg: MainToWorkerMessage) => {
          if (msg.kind === "invoke" && msg.method === "prompt") {
            setTimeout(() => proc.crash(137), 5);
          }
        });
      } else {
        proc.on("toWorker", (msg: MainToWorkerMessage) => {
          if (msg.kind === "invoke" && msg.method === "waitUntilReady") {
            proc.emitFromWorker({ kind: "resolve", id: msg.id, ok: true, value: undefined });
          }
          if (msg.kind === "shutdown") {
            queueMicrotask(() => proc.emit("exit", 0));
          }
        });
      }
      return proc;
    });

    await expect(client.callWorker("prompt", "crash me")).rejects.toThrow(/exited unexpectedly/i);
    expect(client.isRunning()).toBe(false);

    await client.callWorker("waitUntilReady");
    expect(spawnCount).toBe(2);
    expect(client.getMirror().cwd).toBe("C:/ws-2");
    await client.dispose();
  });

  it("executes bridgeInvoke callbacks from Worker cleanly", async () => {
    const proc = new MockUtilityProcess();
    const client = new AgentWorkerClient(() => {
      queueMicrotask(() => {
        proc.emitFromWorker({ kind: "ready", state: createEmptyWorkerStateMirror() });
      });
      return proc;
    });
    const resolvedFromMain = vi.fn(async (op: string, args: unknown[]) => ({ op, echo: args[0] }));
    client.setBridgeHandler(resolvedFromMain);

    proc.on("toWorker", (msg: MainToWorkerMessage) => {
      if (msg.kind === "invoke" && msg.method === "ping") {
        proc.emitFromWorker({ kind: "bridgeInvoke", id: "b-1", op: "externalBrowserAction", args: ["status"] });
      }
      if (msg.kind === "bridgeResolve" && msg.id === "b-1") {
        const pendingInvoke = proc.postedToWorker.find(
          (m): m is Extract<MainToWorkerMessage, { kind: "invoke" }> => m.kind === "invoke" && m.method === "ping",
        );
        if (pendingInvoke) {
          proc.emitFromWorker({ kind: "resolve", id: pendingInvoke.id, ok: true, value: msg.value });
        }
      }
      if (msg.kind === "shutdown") {
        queueMicrotask(() => proc.emit("exit", 0));
      }
    });

    const out = await client.callWorker("ping");
    expect(out).toEqual({ op: "externalBrowserAction", echo: "status" });
    expect(resolvedFromMain).toHaveBeenCalledWith("externalBrowserAction", ["status"]);
    await client.dispose();
  });

  it("sanitizes non-cloneable functions, symbols, and Errors safely", () => {
    const err = Object.assign(new Error("boom"), { code: "E_FAIL" });
    const sanitized = sanitizeForWorkerClone({
      text: "ok",
      fn: () => 1,
      sym: Symbol("s"),
      err,
      nested: new Map([["a", new Set(["x", "y"])]]),
    }) as Record<string, unknown>;

    expect(sanitized.text).toBe("ok");
    expect(sanitized.fn).toBeUndefined();
    expect(sanitized.sym).toBeUndefined();
    expect(sanitized.err).toEqual({ name: "Error", message: "boom", code: "E_FAIL" });
    expect(sanitized.nested).toEqual({ a: ["x", "y"] });
  });

  it("deduplicates traceId logs and avoids duplicate JSON scope keys in agentHostLog", async () => {
    const dir = mkdtempSync(join(tmpdir(), "app-host-log-"));
    dirs.push(dir);
    const logPath = join(dir, "app.log");
    createHostLogger(logPath);

    hostReceived("agent:prompt", "trace-dedupe-1", "sess-1");
    hostReceived("agent:prompt", "trace-dedupe-1", "sess-1");
    hostDispatched("agent:prompt", "trace-dedupe-1", "sess-1");
    hostDispatched("agent:prompt", "trace-dedupe-1", "sess-1");

    await new Promise((r) => setTimeout(r, 250));
    const rolledLogPath = join(dir, "app.1.log");
    const raw = readFileSync(rolledLogPath, "utf8").trim().split(/\r?\n/).filter(Boolean);
    expect(raw.filter((l) => l.includes("ipc.received") && l.includes("trace-dedupe-1"))).toHaveLength(1);
    expect(raw.filter((l) => l.includes("ipc.dispatched") && l.includes("trace-dedupe-1"))).toHaveLength(1);
    for (const line of raw) {
      const scopeMatches = line.match(/"scope"\s*:/g) ?? [];
      expect(scopeMatches.length).toBeLessThanOrEqual(1);
    }
  });

  it("does not treat worker proxy as a thenable when awaited or wrapped in Promise.resolve", async () => {
    const callSpy = vi.fn(async () => undefined);
    const client = {
      getMirror: () => createEmptyWorkerStateMirror(),
      onEvent: () => () => undefined,
      onPluginEvent: () => () => undefined,
      ensureStarted: async () => undefined,
      callWorker: callSpy,
    } as unknown as AgentWorkerClient;

    const proxy = createWorkerAgentHostProxy(client);
    expect((proxy as unknown as Record<string, unknown>).then).toBeUndefined();
    expect((proxy as unknown as Record<string, unknown>).catch).toBeUndefined();
    expect((proxy as unknown as Record<string, unknown>).finally).toBeUndefined();
    const resolved = await Promise.resolve(proxy);
    expect(resolved).toBe(proxy);
    expect(callSpy).not.toHaveBeenCalled();
  });
});
