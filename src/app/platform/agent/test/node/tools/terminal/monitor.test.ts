/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { afterEach, describe, expect, it, vi } from "vitest";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
  __setMonitorTestingHooksForTest,
  disposeAllMonitors,
  listMonitors,
  readMonitorEvents,
  startMonitor,
  stopMonitor,
  stopSessionMonitors,
  type MonitorEngineHooks,
} from "../../../../node/tools/terminal/monitor/monitor";
import { registerMonitorTool } from "../../../../node/tools/terminal/monitor/monitorTool";

interface FakeProc {
  id: string;
  pid: number;
  exited: boolean;
  exitCode: number | null;
  buffer: string;
  killed: boolean;
  kill: () => void;
}

describe("Monitor engine and monitor tool", () => {
  const procs = new Map<string, FakeProc>();
  const delivered: Array<{ sessionId: string; id: string; lines: string[] }> = [];
  let seq = 0;

  function installHooks(): void {
    procs.clear();
    delivered.length = 0;
    const hooks: MonitorEngineHooks = {
      spawn: () => {
        seq += 1;
        const proc: FakeProc = {
          id: `fake-${seq}`,
          pid: 4000 + seq,
          exited: false,
          exitCode: null,
          buffer: "",
          killed: false,
          kill() {
            proc.killed = true;
            proc.exited = true;
          },
        };
        procs.set(proc.id, proc);
        return proc;
      },
      get: (id) => procs.get(id),
      kill: (id) => {
        const proc = procs.get(id);
        if (!proc) return false;
        proc.kill();
        return true;
      },
      deliver: (sessionId, snapshot, lines) => {
        delivered.push({ sessionId, id: snapshot.id, lines: [...lines] });
      },
    };
    __setMonitorTestingHooksForTest(hooks);
  }

  function onlyProc(): FakeProc {
    const all = [...procs.values()];
    expect(all.length).toBe(1);
    return all[0]!;
  }

  afterEach(() => {
    __setMonitorTestingHooksForTest(null);
    vi.useRealTimers();
  });

  it("matches text lines, keeps a cursor for poll, and delivers batches", async () => {
    vi.useFakeTimers();
    installHooks();
    const snap = startMonitor({
      command: "node app.js",
      cwd: "C:/repo",
      sessionId: "s1",
      pattern: "error",
      pollIntervalMs: 100,
    });
    expect(snap.status).toBe("running");
    const proc = onlyProc();

    proc.buffer += "ok line\nERROR one\n";

    await vi.advanceTimersByTimeAsync(150);
    expect(delivered.length).toBe(1);
    expect(delivered[0]!.lines).toEqual(["ERROR one"]);

    const first = readMonitorEvents(snap.id);
    expect(first?.events.map((e) => e.line)).toEqual(["ERROR one"]);
    const second = readMonitorEvents(snap.id);
    expect(second?.events).toEqual([]);

    proc.buffer += "error two\nnot relevant\nError three\n";
    await vi.advanceTimersByTimeAsync(150);
    const third = readMonitorEvents(snap.id);
    expect(third?.events.map((e) => e.line)).toEqual(["error two", "Error three"]);
    expect(delivered.at(-1)!.lines).toEqual(["error two", "Error three"]);
  });

  it("validates regex patterns and matches with regex when requested", async () => {
    vi.useFakeTimers();
    installHooks();
    expect(() =>
      startMonitor({ command: "x", cwd: "C:/repo", sessionId: "s1", pattern: "[", regex: true }),
    ).toThrow(/Invalid monitor regex/);

    const snap = startMonitor({
      command: "node app.js",
      cwd: "C:/repo",
      sessionId: "s1",
      pattern: "warn(ing)?:\\d+",
      regex: true,
      pollIntervalMs: 100,
    });
    const proc = [...procs.values()].at(-1)!;
    proc.buffer += "hello\nwarning:42\nwarn:7\n";
    await vi.advanceTimersByTimeAsync(150);
    const res = readMonitorEvents(snap.id);
    expect(res?.events.map((e) => e.line)).toEqual(["warning:42", "warn:7"]);
  });

  it("scrubs secrets and caps long lines in events", async () => {
    vi.useFakeTimers();
    installHooks();
    const snap = startMonitor({ command: "x", cwd: "C:/repo", sessionId: "s1", pollIntervalMs: 100 });
    const proc = onlyProc();
    const token = "sk-ant-" + "abcdefghijklmnopqrstuvwx1234";
    proc.buffer += `token=${token}\n` + "A".repeat(2500) + "\n";
    await vi.advanceTimersByTimeAsync(150);
    const res = readMonitorEvents(snap.id);
    expect(res?.events.length).toBe(2);
    expect(res?.events[0]!.line).toContain("[REDACTED:ANTHROPIC_KEY]");
    expect(res?.events[0]!.line).not.toContain(token);
    expect(res?.events[1]!.line.length).toBeLessThanOrEqual(2015);
  });

  it("stops on idle timeout, max duration, and max events", async () => {
    vi.useFakeTimers();
    installHooks();
    const idle = startMonitor({
      command: "x",
      cwd: "C:/repo",
      sessionId: "s1",
      idleTimeoutMs: 500,
      pollIntervalMs: 100,
    });
    await vi.advanceTimersByTimeAsync(350);
    expect(readMonitorEvents(idle.id)?.monitor.status).toBe("running");
    await vi.advanceTimersByTimeAsync(300);
    expect(readMonitorEvents(idle.id)?.monitor.status).toBe("timed_out");
    expect([...procs.values()][0]!.killed).toBe(true);

    const duration = startMonitor({
      command: "y",
      cwd: "C:/repo",
      sessionId: "s1",
      idleTimeoutMs: 10_000,
      maxDurationMs: 1000,
      pollIntervalMs: 100,
    });
    await vi.advanceTimersByTimeAsync(1200);
    expect(readMonitorEvents(duration.id)?.monitor.status).toBe("timed_out");

    const maxEvents = startMonitor({
      command: "z",
      cwd: "C:/repo",
      sessionId: "s1",
      maxEvents: 2,
      pollIntervalMs: 100,
    });
    const proc = [...procs.values()][2]!;
    proc.buffer += "one\ntwo\nthree\n";
    await vi.advanceTimersByTimeAsync(150);
    const res = readMonitorEvents(maxEvents.id);
    expect(res?.monitor.status).toBe("max_events");
    expect(res?.monitor.events.map((e) => e.line)).toEqual(["one", "two"]);
    expect(proc.killed).toBe(true);
  });

  it("stops via stopMonitor, AbortSignal, and session stop, and marks normal exit completed", async () => {
    vi.useFakeTimers();
    installHooks();
    const a = startMonitor({ command: "a", cwd: "C:/repo", sessionId: "sA", pollIntervalMs: 100 });
    stopMonitor(a.id);
    expect(readMonitorEvents(a.id)?.monitor.status).toBe("stopped");
    expect([...procs.values()][0]!.killed).toBe(true);

    const controller = new AbortController();
    const b = startMonitor({
      command: "b",
      cwd: "C:/repo",
      sessionId: "sA",
      pollIntervalMs: 100,
      signal: controller.signal,
    });
    controller.abort();
    expect(readMonitorEvents(b.id)?.monitor.status).toBe("stopped");

    const c = startMonitor({ command: "c", cwd: "C:/repo", sessionId: "sA", pollIntervalMs: 100 });
    const d = startMonitor({ command: "d", cwd: "C:/repo", sessionId: "sB", pollIntervalMs: 100 });
    expect(stopSessionMonitors("sA")).toBe(1);
    expect(readMonitorEvents(c.id)?.monitor.status).toBe("stopped");
    expect(readMonitorEvents(d.id)?.monitor.status).toBe("running");
    expect(listMonitors("sA").some((m) => m.id === d.id)).toBe(false);
    expect(listMonitors("sA").some((m) => m.id === c.id)).toBe(true);

    const procD = [...procs.values()][3]!;
    procD.exited = true;
    procD.exitCode = 0;
    procD.buffer += "tail line without newline";
    await vi.advanceTimersByTimeAsync(150);
    const res = readMonitorEvents(d.id);
    expect(res?.monitor.status).toBe("completed");
    expect(res?.events.map((e) => e.line)).toEqual(["tail line without newline"]);

    const e = startMonitor({ command: "e", cwd: "C:/repo", sessionId: "sC", pollIntervalMs: 100 });
    const procE = [...procs.values()][4]!;
    procE.exited = true;
    procE.exitCode = 2;
    await vi.advanceTimersByTimeAsync(150);
    expect(readMonitorEvents(e.id)?.monitor.status).toBe("failed");
  });

  it("registers the monitor tool with start, poll, list, stop actions and stops on agent_end", async () => {
    vi.useFakeTimers();
    installHooks();
    const registered = new Map<string, { execute: (...args: unknown[]) => Promise<unknown> }>();
    const handlers = new Map<string, Array<(...args: unknown[]) => unknown>>();
    const pi = {
      registerTool: (def: { name: string; execute: (...args: unknown[]) => Promise<unknown> }) =>
        registered.set(def.name, def),
      on: (event: string, fn: (...args: unknown[]) => unknown) => {
        const list = handlers.get(event) ?? [];
        list.push(fn);
        handlers.set(event, list);
      },
    } as unknown as ExtensionAPI;
    registerMonitorTool(pi, "C:/repo");
    const tool = registered.get("monitor")!;
    expect(tool).toBeTruthy();

    const ctx = { cwd: "C:/repo", sessionId: "s-tool" };
    const called = (params: Record<string, unknown>) => tool.execute("tc", params, undefined, undefined, ctx);

    const startRes = (await called({ action: "start", command: "node watch.js", pattern: "READY" })) as {
      details: { monitor: { id: string } };
    };
    const id = startRes.details.monitor.id;
    onlyProc().buffer += "READY now\n";

    await vi.advanceTimersByTimeAsync(300);
    const pollRes = (await called({ action: "poll", id })) as {
      content: Array<{ text: string }>;
      details: { events: Array<{ line: string }> };
    };
    expect(pollRes.details.events.map((e) => e.line)).toEqual(["READY now"]);
    expect(pollRes.content[0]!.text).toContain("READY now");

    const listRes = (await called({ action: "list" })) as { details: { count: number } };
    expect(listRes.details.count).toBe(1);

    // Unknown action rejected
    await expect(called({ action: "bogus" })).resolves.toMatchObject({ details: { ok: false } });

    for (const fn of handlers.get("agent_end") ?? []) fn({}, ctx);
    const pollAfter = (await called({ action: "poll", id })) as { details: { monitor: { status: string } } };
    expect(pollAfter.details.monitor.status).toBe("stopped");
    expect(onlyProc().killed).toBe(true);

    const stopRes = (await called({ action: "stop", id })) as { details: { monitor: { status: string } } };
    expect(stopRes.details.monitor.status).toBe("stopped");
    disposeAllMonitors();
  });
});
