/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { invoke } from "@app/platform/electronApi";

export type BackgroundSessionState = "running" | "waiting-approval" | "completed" | "failed" | "stopped";

export interface BackgroundSessionRecord {
  sessionId: string;
  title: string;
  cwd?: string;
  state: BackgroundSessionState;
  startedAt: number;
  updatedAt: number;
  finishedAt?: number;
  unread: boolean;
  summary?: string;
}

export async function ninsorAgentBackgroundList(): Promise<BackgroundSessionRecord[]> {
  const res = await invoke<{ sessions?: BackgroundSessionRecord[] }>("sessionBackground:list", {});
  return res?.sessions ?? [];
}

export async function ninsorAgentBackgroundDetach(
  sessionId: string,
  options?: { cwd?: string; title?: string },
): Promise<BackgroundSessionRecord | undefined> {
  const res = await invoke<{ session?: BackgroundSessionRecord }>("sessionBackground:detach", {
    sessionId,
    ...(options?.cwd ? { cwd: options.cwd } : {}),
    ...(options?.title ? { title: options.title } : {}),
  });
  return res?.session;
}

export async function ninsorAgentBackgroundRead(sessionId: string): Promise<BackgroundSessionRecord | undefined> {
  const res = await invoke<{ session?: BackgroundSessionRecord }>("sessionBackground:read", { sessionId });
  return res?.session ?? undefined;
}

export async function ninsorAgentBackgroundRemove(sessionId: string): Promise<boolean> {
  const res = await invoke<{ removed?: boolean }>("sessionBackground:remove", { sessionId });
  return res?.removed === true;
}
