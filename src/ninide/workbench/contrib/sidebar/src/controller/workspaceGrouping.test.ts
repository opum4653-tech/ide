/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import {
  buildGroupedRepositories,
  normalizeWorkspacePath,
  projectGroupKey,
} from "./workspaceGrouping";
import type { SessionSummary } from "@ninide/shared-types";
import type { ProjectMeta } from "@ninide/ui-state/projects-store";
import type { WorkspaceInfo } from "@ninide/ui-contract/pi-client";

function makeProject(partial: Partial<ProjectMeta> & { id: string; name: string }): ProjectMeta {
  return {
    createdAt: "2026-12-01T00:00:00.000Z",
    connectors: [],
    experts: [],
    skills: [],
    plans: [],
    tasks: [],
    assets: [],
    dataSources: [],
    members: [],
    activities: [],
    conversations: [],
    ...partial,
  };
}

function makeSession(partial: Partial<SessionSummary> & { sessionId: string }): SessionSummary {
  return {
    title: "Session",
    cwd: "",
    ...partial,
  };
}

describe("workspaceGrouping", () => {
  it("normalizes Windows slashes, casing, and trailing separators deterministically", () => {
    expect(normalizeWorkspacePath("C:\\Users\\Sajala\\MyRepo\\")).toBe("c:/users/sajala/myrepo");
    expect(normalizeWorkspacePath("c:/users/sajala/myrepo///")).toBe("c:/users/sajala/myrepo");
    expect(normalizeWorkspacePath("D:\\")).toBe("d:/");
  });

  it("merges folder-backed projects with matching workspace groups and renders standalone projects separately", () => {
    const workspaces: WorkspaceInfo[] = [
      { workspaceId: "ws-1", cwd: "C:\\Users\\Sajala\\Documents\\NinIDE", sessionCount: 1, title: "NinIDE" },
    ];
    const projects: ProjectMeta[] = [
      makeProject({
        id: "proj-linked",
        name: "NinIDE Core",
        cwd: "c:/users/sajala/documents/ninide/",
      }),
      makeProject({
        id: "proj-standalone",
        name: "Research Plan",
        conversations: [{ sessionId: "s-proj-1", title: "Spec", createdAt: "2026-12-02T00:00:00.000Z" }],
      }),
    ];
    const filteredSessions: SessionSummary[] = [
      makeSession({ sessionId: "s-repo-1", cwd: "C:/Users/Sajala/Documents/NinIDE/" }),
      makeSession({ sessionId: "s-proj-1", cwd: "C:\\Users\\Sajala" }),
      makeSession({ sessionId: "s-orphan-folder", cwd: "D:\\Work\\ExternalApp" }),
      makeSession({ sessionId: "s-scratch", cwd: "C:\\Users\\Sajala" }),
    ];

    const grouped = buildGroupedRepositories({
      workspaces,
      projects,
      filteredSessions,
      homeCwd: "C:\\Users\\Sajala\\",
      showEmptyRepos: false,
    });

    expect(grouped.repos.map((r) => r.name)).toEqual(["NinIDE", "Research Plan", "ExternalApp"]);
    expect(grouped.repos[0]?.projectId).toBe("proj-linked");
    expect(grouped.repos[0]?.sessions.map((s) => s.sessionId)).toEqual(["s-repo-1"]);

    expect(grouped.repos[1]?.key).toBe(projectGroupKey("proj-standalone"));
    expect(grouped.repos[1]?.kind).toBe("project");
    expect(grouped.repos[1]?.sessions.map((s) => s.sessionId)).toEqual(["s-proj-1"]);

    expect(grouped.repos[2]?.sessions.map((s) => s.sessionId)).toEqual(["s-orphan-folder"]);
    expect(grouped.noRepo.map((s) => s.sessionId)).toEqual(["s-scratch"]);
  });

  it("keeps empty projects visible even when showEmptyRepos is false", () => {
    const grouped = buildGroupedRepositories({
      workspaces: [],
      projects: [makeProject({ id: "proj-new", name: "Fresh Project" })],
      filteredSessions: [],
      homeCwd: "C:\\Users\\Sajala",
      showEmptyRepos: false,
    });
    expect(grouped.repos).toHaveLength(1);
    expect(grouped.repos[0]?.name).toBe("Fresh Project");
    expect(grouped.repos[0]?.sessions).toEqual([]);
  });
});
