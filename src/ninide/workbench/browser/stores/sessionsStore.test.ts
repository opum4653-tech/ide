/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { beforeEach, describe, expect, it } from "vitest";
import type { SessionSummary } from "@ninide/shared-types";

import { useSessionsStore } from "./sessionsStore";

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
