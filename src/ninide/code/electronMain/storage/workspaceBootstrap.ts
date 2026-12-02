/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  WorkspaceBootstrapStore,
  storageMetricsRegistry,
  TaskBootstrapStore,
  CollaborationBootstrapStore,
  agentPath,
  type WorkspaceBootstrapSnapshot,
  type TaskBootstrapSnapshot,
  type CollaborationBootstrapSnapshot,
} from "@ninide/storage";

function databasePath(): string {
  return agentPath("ninide.sqlite");
}

let cached: WorkspaceBootstrapStore | undefined;

export function workspaceBootstrapStore(): WorkspaceBootstrapStore {
  return (cached ??= new WorkspaceBootstrapStore({ databasePath: databasePath() }));
}

export async function resetWorkspaceBootstrapStore(): Promise<void> {
  if (!cached) return;
  const previous = cached;
  cached = undefined;
  await previous.close();
}

export async function loadWorkspaceBootstrap(): Promise<WorkspaceBootstrapSnapshot> {
  return workspaceBootstrapStore().snapshot();
}

export function recentStorageMetrics(limit = 8) {
  return storageMetricsRegistry().recentHistory(limit);
}

let taskStore: TaskBootstrapStore | undefined;

export function taskBootstrapStore(): TaskBootstrapStore {
  return (taskStore ??= new TaskBootstrapStore({ databasePath: databasePath() }));
}

export async function loadTaskBootstrap(sessionId: string): Promise<TaskBootstrapSnapshot> {
  return taskBootstrapStore().snapshot(sessionId);
}

export async function resetTaskBootstrapStore(): Promise<void> {
  if (taskStore) {
    await taskStore.close();
    taskStore = undefined;
  }
}

let collabStore: CollaborationBootstrapStore | undefined;

export function collaborationBootstrapStore(): CollaborationBootstrapStore {
  return (collabStore ??= new CollaborationBootstrapStore({
    databasePath: databasePath(),
    stream: "collaboration:renderer-bootstrap",
  }));
}

export function loadCollaborationBootstrap(): CollaborationBootstrapSnapshot {
  return collaborationBootstrapStore().snapshot();
}

export async function resetCollaborationBootstrapStore(): Promise<void> {
  if (collabStore) {
    await collabStore.close();
    collabStore = undefined;
  }
}
