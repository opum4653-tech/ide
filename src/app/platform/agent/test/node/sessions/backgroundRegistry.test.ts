/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  __setBackgroundRegistryPathForTest,
  clearBackgroundWaitingApproval,
  completeBackgroundSession,
  configureBackgroundEvents,
  getBackgroundSession,
  listBackgroundSessions,
  markBackgroundRead,
  markBackgroundWaitingApproval,
  reconcileBackgroundOnBoot,
  recordBackgroundDetach,
  removeBackgroundSession,
} from "../../../node/sessions/backgroundRegistry";

describe("background session registry", () => {
  let dir: string;
  let storePath: string;
  let events: Array<{ channel: string; payload: unknown }>;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "app-bg-"));
    storePath = join(dir, "background-sessions.json");
    __setBackgroundRegistryPathForTest(storePath);
    events = [];
    configureBackgroundEvents((channel, payload) => events.push({ channel, payload }));
  });

  afterEach(() => {
    __setBackgroundRegistryPathForTest(null);
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    } catch {
      // ignore transient Windows lock in temp dir
    }
  });

  it("detaches a session, persists it, and reloads it from disk", () => {
    const record = recordBackgroundDetach({ sessionId: "s-1", title: "Fix build", cwd: "C:/repo" });
    expect(record.state).toBe("running");
    expect(record.unread).toBe(false);
    expect(events.some((e) => e.channel === "app://background-sessions-changed")).toBe(true);

    const persisted = JSON.parse(readFileSync(storePath, "utf8")) as { sessions: Array<{ sessionId: string }> };
    expect(persisted.sessions.map((s) => s.sessionId)).toEqual(["s-1"]);

    __setBackgroundRegistryPathForTest(storePath);
    configureBackgroundEvents((channel, payload) => events.push({ channel, payload }));
    const reloaded = listBackgroundSessions();
    expect(reloaded.length).toBe(1);
    expect(reloaded[0]!.title).toBe("Fix build");
    expect(reloaded[0]!.cwd).toBe("C:/repo");
  });

  it("moves between running and waiting-approval only for active records", () => {
    recordBackgroundDetach({ sessionId: "s-2", title: "Deploy" });
    markBackgroundWaitingApproval("s-2");
    expect(getBackgroundSession("s-2")?.state).toBe("waiting-approval");
    clearBackgroundWaitingApproval("s-2");
    expect(getBackgroundSession("s-2")?.state).toBe("running");

    markBackgroundWaitingApproval("unknown-session");
    expect(getBackgroundSession("unknown-session")).toBeUndefined();
  });

  it("completes with scrubbed summary, unread flag, notification, and ignores duplicate completion", () => {
    recordBackgroundDetach({ sessionId: "s-3", title: "Refactor" });
    const token = "sk-ant-" + "abcdefghijklmnopqrstuvwx1234";
    const done = completeBackgroundSession("s-3", "completed", `done ${token}`);
    expect(done?.state).toBe("completed");
    expect(done?.unread).toBe(true);
    expect(done?.summary).toContain("[REDACTED:ANTHROPIC_KEY]");
    expect(done?.summary).not.toContain(token);

    const notification = events.find((e) => e.channel === "pi://notification");
    expect(notification).toBeTruthy();
    expect((notification!.payload as { message: string }).message).toContain("Refactor");

    expect(completeBackgroundSession("s-3", "failed", "late")).toBeNull();
  });

  it("marks failed sessions with an error notification and clears unread on read", () => {
    recordBackgroundDetach({ sessionId: "s-4", title: "Tests" });
    completeBackgroundSession("s-4", "failed", "exit code 1");
    expect(getBackgroundSession("s-4")?.state).toBe("failed");
    const notification = events.find((e) => e.channel === "pi://notification");
    expect((notification!.payload as { type: string }).type).toBe("error");

    markBackgroundRead("s-4");
    expect(getBackgroundSession("s-4")?.unread).toBe(false);
  });

  it("stops without unread flag and removes records", () => {
    recordBackgroundDetach({ sessionId: "s-5", title: "Long task" });
    completeBackgroundSession("s-5", "stopped", "Cancelled by user.");
    expect(getBackgroundSession("s-5")?.state).toBe("stopped");
    expect(getBackgroundSession("s-5")?.unread).toBe(false);
    expect(removeBackgroundSession("s-5")).toBe(true);
    expect(removeBackgroundSession("s-5")).toBe(false);
    expect(listBackgroundSessions()).toEqual([]);
  });

  it("reconciles interrupted sessions to stopped on boot without deleting them", () => {
    writeFileSync(
      storePath,
      JSON.stringify({
        version: 1,
        sessions: [
          { sessionId: "s-run", title: "Running", state: "running", startedAt: 1, updatedAt: 2, unread: false },
          {
            sessionId: "s-wait",
            title: "Waiting",
            state: "waiting-approval",
            startedAt: 1,
            updatedAt: 2,
            unread: true,
          },
          {
            sessionId: "s-done",
            title: "Done",
            state: "completed",
            startedAt: 1,
            updatedAt: 2,
            finishedAt: 3,
            unread: true,
          },
        ],
      }),
      "utf8",
    );
    __setBackgroundRegistryPathForTest(storePath);
    configureBackgroundEvents((channel, payload) => events.push({ channel, payload }));

    expect(reconcileBackgroundOnBoot()).toBe(2);
    expect(getBackgroundSession("s-run")?.state).toBe("stopped");
    expect(getBackgroundSession("s-run")?.summary).toMatch(/restart/i);
    expect(getBackgroundSession("s-wait")?.state).toBe("stopped");
    expect(getBackgroundSession("s-done")?.state).toBe("completed");
    expect(getBackgroundSession("s-done")?.unread).toBe(true);
    expect(reconcileBackgroundOnBoot()).toBe(0);
  });

  it("starts empty on corrupt JSON and drops invalid entries", () => {
    writeFileSync(storePath, "{not json", "utf8");
    __setBackgroundRegistryPathForTest(storePath);
    expect(listBackgroundSessions()).toEqual([]);

    writeFileSync(
      storePath,
      JSON.stringify({
        version: 1,
        sessions: [
          { sessionId: "", title: "bad", state: "running" },
          { sessionId: "s-ok", title: "Good", state: "running", startedAt: 5, updatedAt: 6 },
          { sessionId: "s-bad-state", title: "Bad", state: "weird" },
        ],
      }),
      "utf8",
    );
    __setBackgroundRegistryPathForTest(storePath);
    expect(listBackgroundSessions().map((s) => s.sessionId)).toEqual(["s-ok"]);
  });
});
