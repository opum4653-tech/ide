/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { app, session, type DownloadItem, type Session, type WebContents } from "electron";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { BrowserDownloadEntry, BrowserProfileKind } from "./types";

const PARTITION_MAP: Record<BrowserProfileKind, string> = {
  user: "persist:ninidebrowseruser",
  agent: "persist:ninidebrowseragent",
  ephemeral: "ninidebrowserprivate",
};

const configuredSessions = new WeakSet<Session>();
const activeDownloads = new Map<string, DownloadItem>();

export function cancelDownloadItem(downloadId: string): boolean {
  const item = activeDownloads.get(downloadId);
  if (!item) return false;
  try {
    item.cancel();
    return true;
  } catch {
    return false;
  }
}

export interface DownloadCoordinatorCallbacks {
  confirmDownload: (item: { filename: string; url: string; totalBytes: number; mimeType: string; tabId: string }) => Promise<boolean>;
  getTabIdForWebContents: (wc: WebContents) => string;
  onDownloadUpdate: (entry: BrowserDownloadEntry) => void;
}

export function getPartitionName(profile: BrowserProfileKind): string {
  return PARTITION_MAP[profile] ?? PARTITION_MAP.user;
}

export function getBrowserSession(
  profile: BrowserProfileKind,
  callbacks: DownloadCoordinatorCallbacks,
): Session {
  const partition = getPartitionName(profile);
  const ses = session.fromPartition(partition);
  if (configuredSessions.has(ses)) return ses;
  configuredSessions.add(ses);

  ses.setPermissionCheckHandler((_wc, permission) => {
    const allowed = permission === "clipboard-sanitized-write";
    return allowed;
  });

  ses.setPermissionRequestHandler((_wc, permission, callback) => {
    const autoAllow = permission === "clipboard-sanitized-write" || permission === "fullscreen";
    callback(autoAllow);
  });

  ses.on("will-download", (_event, item: DownloadItem, wc: WebContents) => {
    const id = randomUUID();
    const tabId = callbacks.getTabIdForWebContents(wc);
    const filename = basename(item.getFilename() || "download.bin").replace(/[<>:"/\\|?*]/g, "_");
    const downloadsDir = (() => {
      try {
        return app.getPath("downloads");
      } catch {
        return tmpdir();
      }
    })();
    const savePath = join(downloadsDir, filename);
    item.setSavePath(savePath);

    const entry: BrowserDownloadEntry = {
      id,
      tabId,
      url: item.getURL(),
      filename,
      savePath,
      mimeType: item.getMimeType() || "application/octet-stream",
      receivedBytes: 0,
      totalBytes: item.getTotalBytes(),
      state: "progressing",
      startedAt: new Date().toISOString(),
    };

    activeDownloads.set(id, item);
    item.pause();
    void callbacks
      .confirmDownload({
        filename,
        url: item.getURL(),
        totalBytes: item.getTotalBytes(),
        mimeType: entry.mimeType,
        tabId,
      })
      .then((approved) => {
        if (!approved) {
          item.cancel();
          activeDownloads.delete(id);
          entry.state = "cancelled";
          callbacks.onDownloadUpdate({ ...entry });
          return;
        }
        callbacks.onDownloadUpdate({ ...entry });
        if (item.isPaused()) item.resume();
      })
      .catch(() => {
        activeDownloads.delete(id);
        item.cancel();
      });

    item.on("updated", (_ev, state) => {
      entry.receivedBytes = item.getReceivedBytes();
      entry.totalBytes = item.getTotalBytes();
      if (state === "interrupted") {
        entry.state = "interrupted";
      }
      callbacks.onDownloadUpdate({ ...entry });
    });

    item.once("done", (_ev, state) => {
      activeDownloads.delete(id);
      entry.receivedBytes = item.getReceivedBytes();
      entry.totalBytes = item.getTotalBytes();
      entry.state = state === "completed" ? "completed" : state === "cancelled" ? "cancelled" : "interrupted";
      entry.completedAt = new Date().toISOString();
      callbacks.onDownloadUpdate({ ...entry });
    });
  });

  return ses;
}

export async function clearProfileData(profile: BrowserProfileKind): Promise<void> {
  const ses = session.fromPartition(getPartitionName(profile));
  await ses.clearStorageData();
  await ses.clearCache();
}
