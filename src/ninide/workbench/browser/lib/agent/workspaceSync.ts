/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  piCreateWorkspace,
  piListSessions,
  piListWorkspaceRegistry,
  type WorkspaceInfo,
} from "@ninide/ui-contract/pi-client";
import type { SessionSummary } from "@ninide/shared-types";
import { useSessionsStore } from "@/stores/sessionsStore";

export interface RegisteredWorkspaceSnapshot {
  selectedCwd: string;
  workspaces: WorkspaceInfo[];
  sessions: SessionSummary[];
}

/**
 * Ensures a workspace folder is registered in the workspace registry, its persisted
 * sessions are loaded into `useSessionsStore`, and its sidebar group is expanded.
 */
export async function registerAndHydrateWorkspace(cwd: string): Promise<RegisteredWorkspaceSnapshot> {
  const created = await piCreateWorkspace(cwd).catch(() => null);
  const selectedCwd = created?.workspace?.cwd ?? created?.workspace?.path ?? cwd;
  const [registry, sessions] = await Promise.all([
    piListWorkspaceRegistry().catch(() => null),
    piListSessions(selectedCwd).catch(() => [] as SessionSummary[]),
  ]);

  const store = useSessionsStore.getState();
  const nextWorkspaces = registry?.items ?? store.workspaces;
  store.setWorkspaces(nextWorkspaces);
  store.setWorkspaceSessions(selectedCwd, sessions);
  store.setExpanded(selectedCwd, true);

  return {
    selectedCwd,
    workspaces: nextWorkspaces,
    sessions,
  };
}
