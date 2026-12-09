/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { SessionSummary } from "@app/shared-types";
import type { WorkspaceInfo } from "@app/ui-contract/pi-client";
import type { ProjectMeta } from "@app/ui-state/projects-store";

export interface SidebarRepoGroup {
  /** Canonical lookup/expand key (actual cwd for folder groups, `__project__:<id>` for folderless projects). */
  key: string;
  /** Backing workspace folder path (empty string for standalone folderless projects). */
  cwd: string;
  workspaceId?: string;
  projectId?: string;
  kind: "workspace" | "project";
  name: string;
  sessions: SessionSummary[];
}

export interface GroupedSidebarRepositories {
  repos: SidebarRepoGroup[];
  noRepo: SessionSummary[];
}

/**
 * Normalizes a file-system path across Windows/macOS/Linux for canonical workspace/project matching:
 * converts backslashes, lowercases drive/path characters consistently, and strips redundant trailing slashes.
 */
export function normalizeWorkspacePath(input: string): string {
  const trimmed = (input || "").trim();
  if (!trimmed) return "";
  const slashed = trimmed.replace(/\\/g, "/");
  if (slashed === "/" || /^[a-zA-Z]:\/$/.test(slashed)) {
    return slashed.toLowerCase();
  }
  return slashed.replace(/\/+$/, "").toLowerCase();
}

export function repoNameFromCwd(cwd: string): string {
  const parts = cwd.replace(/\\/g, "/").split("/").filter(Boolean);
  return parts.length ? parts[parts.length - 1]! : cwd;
}

export function projectGroupKey(projectId: string): string {
  return `__project__:${projectId}`;
}

export function buildGroupedRepositories(args: {
  workspaces: readonly WorkspaceInfo[];
  projects: readonly ProjectMeta[];
  filteredSessions: readonly SessionSummary[];
  homeCwd?: string;
  showEmptyRepos: boolean;
  searchQuery?: string;
}): GroupedSidebarRepositories {
  const {
    workspaces,
    projects,
    filteredSessions,
    homeCwd = "",
    showEmptyRepos,
    searchQuery = "",
  } = args;

  const normHome = normalizeWorkspacePath(homeCwd);
  const query = searchQuery.trim().toLowerCase();
  const byCwd = new Map<string, SidebarRepoGroup>();
  const ordered: SidebarRepoGroup[] = [];
  const byProjectConv = new Map<string, SidebarRepoGroup>();

  const registerGroup = (group: SidebarRepoGroup): SidebarRepoGroup => {
    ordered.push(group);
    return group;
  };

  // 1. Seed registered workspaces (Repositories)
  for (const ws of workspaces) {
    const norm = normalizeWorkspacePath(ws.cwd);
    if (!norm) continue;
    if (byCwd.has(norm)) continue;
    const group = registerGroup({
      key: ws.cwd,
      cwd: ws.cwd,
      workspaceId: ws.workspaceId,
      kind: "workspace",
      name: ws.title || repoNameFromCwd(ws.cwd),
      sessions: [],
    });
    byCwd.set(norm, group);
  }

  // 2. Merge Projects (both folder-backed and standalone projects)
  for (const project of projects) {
    const projectNorm = project.cwd ? normalizeWorkspacePath(project.cwd) : "";
    let group: SidebarRepoGroup | undefined;

    if (projectNorm && byCwd.has(projectNorm)) {
      group = byCwd.get(projectNorm)!;
      group.projectId = project.id;
      if (!group.workspaceId && project.name) {
        group.name = project.name;
      }
    } else if (projectNorm && project.cwd) {
      group = registerGroup({
        key: project.cwd,
        cwd: project.cwd,
        projectId: project.id,
        kind: "workspace",
        name: project.name || repoNameFromCwd(project.cwd),
        sessions: [],
      });
      byCwd.set(projectNorm, group);
    } else {
      group = registerGroup({
        key: projectGroupKey(project.id),
        cwd: "",
        projectId: project.id,
        kind: "project",
        name: project.name,
        sessions: [],
      });
    }

    for (const conv of project.conversations) {
      if (conv.sessionId) {
        byProjectConv.set(conv.sessionId, group);
      }
    }
  }

  // 3. Assign sessions (preserving auto-discovered non-home folder groups instead of dropping to No Repo)
  const noRepo: SessionSummary[] = [];
  for (const session of filteredSessions) {
    const linkedProjectGroup = byProjectConv.get(session.sessionId);
    if (linkedProjectGroup) {
      linkedProjectGroup.sessions.push(session);
      continue;
    }

    const sessionNorm = session.cwd ? normalizeWorkspacePath(session.cwd) : "";
    if (sessionNorm && sessionNorm !== normHome) {
      let entry = byCwd.get(sessionNorm);
      if (!entry && session.cwd) {
        entry = registerGroup({
          key: session.cwd,
          cwd: session.cwd,
          kind: "workspace",
          name: repoNameFromCwd(session.cwd),
          sessions: [],
        });
        byCwd.set(sessionNorm, entry);
      }
      if (entry) {
        entry.sessions.push(session);
        continue;
      }
    }

    noRepo.push(session);
  }

  const repos = ordered.filter((group) => {
    if (query) {
      const nameMatches = group.name.toLowerCase().includes(query);
      if (group.sessions.length === 0 && !nameMatches) return false;
      return true;
    }
    return (
      showEmptyRepos ||
      group.sessions.length > 0 ||
      Boolean(group.projectId) ||
      (Boolean(normHome) && normalizeWorkspacePath(group.cwd) === normHome)
    );
  });

  return { repos, noRepo };
}
