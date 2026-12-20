/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { watch, existsSync, type FSWatcher } from "node:fs";
import debounce from "lodash/debounce";
import type { BrowserWindow } from "electron";
import { sendSafe } from "../collaboration/sendSafe";

const IGNORED_SEGMENTS = new Set([
  "node_modules",
  "dist",
  "out",
  ".next",
  ".turbo",
  ".cache",
  ".vite",
  "__pycache__",
]);

function shouldIgnorePath(relPath: string): boolean {
  const normalized = relPath.replace(/\\/g, "/");
  if (!normalized) return false;
  if (normalized.startsWith(".git/objects/") || normalized.startsWith(".git/logs/")) {
    return true;
  }
  const segments = normalized.split("/");
  for (const seg of segments) {
    if (IGNORED_SEGMENTS.has(seg)) return true;
  }
  return false;
}

function isGitMetadataPath(relPath: string): boolean {
  const normalized = relPath.replace(/\\/g, "/");
  return (
    normalized === ".git" ||
    normalized === ".git/HEAD" ||
    normalized === ".git/index" ||
    normalized === ".git/MERGE_HEAD" ||
    normalized.startsWith(".git/refs/")
  );
}

export interface WorkspaceWatcherHandle {
  watch(cwd: string | null | undefined): void;
  dispose(): void;
}

export function createWorkspaceWatcher(getWindow: () => BrowserWindow | null): WorkspaceWatcherHandle {
  let watcher: FSWatcher | null = null;
  let watchedCwd: string | null = null;
  let lastRelPath: string | null = null;

  const emitFs = debounce(() => {
    const win = getWindow();
    if (!win || win.isDestroyed() || !watchedCwd) return;
    sendSafe(win, "workspace://fs-changed", { cwd: watchedCwd, path: lastRelPath });
  }, 220);

  const emitGit = debounce(() => {
    const win = getWindow();
    if (!win || win.isDestroyed() || !watchedCwd) return;
    sendSafe(win, "workspace://git-changed", { cwd: watchedCwd });
  }, 220);

  const stopWatcher = (): void => {
    emitFs.cancel();
    emitGit.cancel();
    if (watcher) {
      try {
        watcher.close();
      } catch {
        // Ignore close failures during teardown.
      }
      watcher = null;
    }
    watchedCwd = null;
    lastRelPath = null;
  };

  return {
    watch(cwd): void {
      const next = (cwd ?? "").trim();
      if (!next || next === watchedCwd) return;
      stopWatcher();
      if (!existsSync(next)) return;
      try {
        watchedCwd = next;
        watcher = watch(next, { recursive: true, persistent: false }, (_eventType, filename) => {
          const rel = typeof filename === "string" ? filename : "";
          if (shouldIgnorePath(rel)) return;
          if (isGitMetadataPath(rel)) {
            emitGit();
            return;
          }
          lastRelPath = rel || null;
          emitFs();
          emitGit();
        });
        watcher.on("error", () => {
          stopWatcher();
        });
      } catch {
        stopWatcher();
      }
    },
    dispose(): void {
      stopWatcher();
    },
  };
}
