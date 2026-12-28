/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { sessionKeepFile, sessionUndoFile } from "@app/contract/ninsorAgentClient";
import { useFileReviewStore } from "@app/state/fileReviewStore";
import type { FileChange } from "@/lib/files/fileChanges";

function waitStepCadence(ms = 80): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

function emitResolvedEvent(detail: {
  sessionId: string;
  path: string;
  resolvedPath?: string;
  cwd?: string;
  action: "keep" | "undo";
}): void {
  window.dispatchEvent(new CustomEvent("app:file-changes-resolved", { detail }));
}

export async function acceptFileChange(
  sessionId: string,
  file: FileChange,
  cwd?: string,
): Promise<{ path: string; ok: boolean }> {
  const res = await sessionKeepFile(sessionId, file.path, {
    cwd,
    toolCallIds: file.toolCallIds,
  });
  if (!res.ok) {
    return { path: file.path, ok: false };
  }
  useFileReviewStore.getState().recordDecisions(
    sessionId,
    [{ path: file.path, action: "keep", toolCallIds: file.toolCallIds }],
    cwd,
  );
  emitResolvedEvent({ sessionId, path: file.path, cwd, action: "keep" });
  return { path: file.path, ok: true };
}

export async function rejectFileChange(
  sessionId: string,
  file: FileChange,
  cwd?: string,
): Promise<{ path: string; deleted?: boolean }> {
  const res = await sessionUndoFile(sessionId, file.path, {
    cwd,
    toolCallIds: file.toolCallIds,
  });
  if (!res.ok) {
    throw new Error(`No pre-edit snapshot recorded for ${file.name}`);
  }
  const finalPath = res.path ?? file.path;
  useFileReviewStore.getState().recordDecisions(
    sessionId,
    [{ path: finalPath, action: "undo", toolCallIds: file.toolCallIds }],
    cwd,
  );
  emitResolvedEvent({ sessionId, path: file.path, resolvedPath: res.path, cwd, action: "undo" });
  return { path: finalPath, deleted: res.deleted };
}

export async function acceptAllFileChanges({
  sessionId,
  files,
  cwd,
  isMounted,
}: {
  sessionId: string;
  files: readonly FileChange[];
  cwd?: string;
  isMounted: () => boolean;
}): Promise<{ acceptedCount: number; failedCount: number }> {
  const queue = [...files];
  let acceptedCount = 0;
  let failedCount = 0;
  for (let i = 0; i < queue.length; i++) {
    if (!isMounted()) break;
    const file = queue[i]!;
    try {
      const res = await acceptFileChange(sessionId, file, cwd);
      if (res.ok) acceptedCount += 1;
      else failedCount += 1;
    } catch {
      failedCount += 1;
    }
    if (i < queue.length - 1 && isMounted()) {
      await waitStepCadence();
    }
  }
  return { acceptedCount, failedCount };
}

export async function rejectAllFileChanges({
  sessionId,
  files,
  cwd,
  isMounted,
}: {
  sessionId: string;
  files: readonly FileChange[];
  cwd?: string;
  isMounted: () => boolean;
}): Promise<{ reverted: FileChange[]; failedCount: number }> {
  const queue = [...files];
  const reverted: FileChange[] = [];
  let failedCount = 0;
  for (let i = 0; i < queue.length; i++) {
    if (!isMounted()) break;
    const file = queue[i]!;
    const res = await sessionUndoFile(sessionId, file.path, {
      cwd,
      toolCallIds: file.toolCallIds,
    }).catch(() => ({ ok: false, restored: false, deleted: false, path: undefined }));
    if (res.ok) {
      reverted.push(file);
      useFileReviewStore.getState().recordDecisions(
        sessionId,
        [{ path: res.path ?? file.path, action: "undo", toolCallIds: file.toolCallIds }],
        cwd,
      );
      emitResolvedEvent({ sessionId, path: file.path, resolvedPath: res.path, cwd, action: "undo" });
    } else {
      failedCount += 1;
    }
    if (i < queue.length - 1 && isMounted()) {
      await waitStepCadence();
    }
  }
  return { reverted, failedCount };
}
