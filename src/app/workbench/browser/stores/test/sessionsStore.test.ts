/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { beforeEach, describe, expect, it } from "vitest";
import type { SessionSummary } from "@app/shared-types";

import { useSessionsStore } from "../sessionsStore";

const session = (sessionId: string, cwd = "/repo"): SessionSummary => ({
  sessionId,
  title: sessionId,
  cwd,
  updatedAt: "2026-11-27T00:00:00.000Z",
});

describe("deleted session tombstones", () => {
  beforeEach(() => {
    useSessionsStore.setState({
      independent: [],
      workspaceSessions: {},
      deletedIds: [],
      currentSessionId: null,
      homeCwd: "/repo",
    });
  });

  it("keeps deleted sessions out of refetches, late events and workspace hydration", () => {
    useSessionsStore.getState().setIndependent([session("a"), session("b")]);
    useSessionsStore.getState().remove("a");
    expect(useSessionsStore.getState().independent.map((item) => item.sessionId)).toEqual(["b"]);

    // Stale list from the main cache and late pi events must not resurrect the chat.
    useSessionsStore.getState().setIndependent([session("a"), session("b")]);
    useSessionsStore.getState().upsert({ sessionId: "a", title: "late completion" });
    useSessionsStore.getState().setWorkspaceSessions("/repo", [session("a")]);

    expect(useSessionsStore.getState().independent.map((item) => item.sessionId)).toEqual(["b"]);
    expect(useSessionsStore.getState().workspaceSessions["/repo"]).toEqual([]);
  });

  it("allows a failed deletion to be restored", () => {
    const deleted = session("a");
    useSessionsStore.getState().setIndependent([deleted]);
    useSessionsStore.getState().remove("a");
    useSessionsStore.getState().unmarkDeleted("a");
    useSessionsStore.getState().upsert(deleted);

    expect(useSessionsStore.getState().independent.map((item) => item.sessionId)).toEqual(["a"]);
  });
});

describe("repository session placement and optimistic title retention", () => {
  beforeEach(() => {
    useSessionsStore.setState({
      independent: [],
      workspaceSessions: {},
      deletedIds: [],
      currentSessionId: null,
      homeCwd: "/home/user",
    });
  });

  it("places repository sessions under workspaceSessions when homeCwd stays neutral and migrates misplaced entries", () => {
    useSessionsStore.getState().upsert({
      sessionId: "s-repo",
      cwd: "/projects/website",
      title: "hi",
      status: "working",
    });
    expect(useSessionsStore.getState().independent).toEqual([]);
    expect(useSessionsStore.getState().workspaceSessions["/projects/website"]?.map((s) => s.sessionId)).toEqual(["s-repo"]);

    // Recover an entry initially added without cwd (e.g. pending inbox) when repo cwd arrives.
    useSessionsStore.getState().upsert({ sessionId: "s-late", title: "New Chat", status: "pending" });
    expect(useSessionsStore.getState().independent.map((s) => s.sessionId)).toEqual(["s-late"]);

    useSessionsStore.getState().upsert({ sessionId: "s-late", cwd: "/projects/website", title: "Fix CSS" });
    expect(useSessionsStore.getState().independent).toEqual([]);
    expect(useSessionsStore.getState().workspaceSessions["/projects/website"]?.map((s) => s.sessionId)).toEqual(["s-late", "s-repo"]);
  });

  it("preserves optimistic non-placeholder titles and working status during stale disk reloads", () => {
    useSessionsStore.getState().upsert({
      sessionId: "s-hi",
      cwd: "/projects/website",
      title: "hi",
      status: "working",
    });
    useSessionsStore.getState().setWorkspaceSessions("/projects/website", [
      {
        sessionId: "s-hi",
        cwd: "/projects/website",
        title: "New Chat",
        updatedAt: "2026-12-14T00:00:00.000Z",
      },
    ]);
    const refreshed = useSessionsStore.getState().workspaceSessions["/projects/website"]?.[0];
    expect(refreshed?.title).toBe("hi");
    expect(refreshed?.status).toBe("working");
  });

  it("patchExisting never creates phantom No Repo rows for untracked or unmigrated sessions", () => {
    useSessionsStore.getState().upsert({
      sessionId: "s-tracked",
      cwd: "/projects/website",
      title: "hi",
      status: "working",
    });
    useSessionsStore.getState().patchExisting({ sessionId: "unmigrated-real-id", title: "App", status: "working" });
    expect(useSessionsStore.getState().independent).toEqual([]);

    useSessionsStore.getState().patchExisting({ sessionId: "s-tracked", status: "completed" });
    expect(useSessionsStore.getState().workspaceSessions["/projects/website"]?.[0]?.status).toBe("completed");
  });
});
