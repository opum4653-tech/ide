/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  DisablementReason,
  State,
  type IAutoUpdateConfiguration,
  type IUpdateActionResult,
  type IUpdateConfigPatch,
  type IUpdateProgress,
  type IUpdateSnapshot,
  type UpdateMode,
} from "@app/update";
import { APP_VERSION } from "./appVersion";
import * as electronApi from "./electronApi";

export type {
  IAutoUpdateConfiguration,
  IUpdateActionResult,
  IUpdateConfigPatch,
  IUpdateProgress,
  IUpdateSnapshot,
  UpdateMode,
};
export { DisablementReason };

const INITIAL_CONFIG: IAutoUpdateConfiguration = {
  mode: "default",
  enableAutoDownload: false,
  configured: false,
  disablementReason: DisablementReason.MissingConfiguration,
};

let currentSnapshot: IUpdateSnapshot = {
  status: "idle",
  state: State.Uninitialized,
  config: INITIAL_CONFIG,
  currentVersion: APP_VERSION,
};

const listeners = new Set<(snapshot: IUpdateSnapshot) => void>();
let bridgeListenersAttached = false;
let hydratePromise: Promise<IUpdateSnapshot> | null = null;
let lastActiveMode: Exclude<UpdateMode, "none"> = "default";

function hasBridge(): boolean {
  if (Object.prototype.hasOwnProperty.call(electronApi, "getElectronBridgeStatus")) {
    return electronApi.getElectronBridgeStatus().available;
  }
  return (
    typeof window !== "undefined" &&
    (window as Window & { api?: { apiVersion?: unknown } }).api?.apiVersion === 1
  );
}

function invokeChannel<T>(channel: string, args?: unknown): Promise<T> {
  if (Object.prototype.hasOwnProperty.call(electronApi, "invoke")) {
    return electronApi.invoke<T>(channel, args);
  }
  return Promise.reject(new Error("Electron invoke bridge unavailable"));
}

function listenChannel<T>(
  channel: string,
  handler: (event: { payload: T }) => void,
): Promise<(() => void) | null> {
  if (Object.prototype.hasOwnProperty.call(electronApi, "listenSafe")) {
    return electronApi.listenSafe<T>(channel, handler);
  }
  if (Object.prototype.hasOwnProperty.call(electronApi, "listen")) {
    return electronApi.listen<T>(channel, handler);
  }
  return Promise.resolve(null);
}

function emitSnapshot(next: IUpdateSnapshot): void {
  if (next.config.mode !== "none") {
    lastActiveMode = next.config.mode;
  }
  currentSnapshot = next;
  for (const listener of listeners) {
    listener(currentSnapshot);
  }
}

export function getUpdateSnapshotState(): IUpdateSnapshot {
  return currentSnapshot;
}

export function getLastActiveUpdateMode(): Exclude<UpdateMode, "none"> {
  return lastActiveMode;
}

export function subscribeUpdateSnapshot(listener: (snapshot: IUpdateSnapshot) => void): () => void {
  listeners.add(listener);
  ensureBridgeListeners();
  void hydrateUpdateSnapshot();
  return () => {
    listeners.delete(listener);
  };
}

function ensureBridgeListeners(): void {
  if (bridgeListenersAttached) return;
  if (!hasBridge()) return;
  bridgeListenersAttached = true;

  void listenChannel<IUpdateSnapshot>("app:auto-update-state", (event) => {
    if (event.payload && typeof event.payload === "object" && "status" in event.payload) {
      emitSnapshot(event.payload);
    }
  });

  void listenChannel<{ version?: string; downloadUrl?: string; notes?: string[] }>(
    "app:auto-update-available",
    (event) => {
      if (!event.payload) return;
      emitSnapshot({
        ...currentSnapshot,
        status: "available",
        version: event.payload.version ?? currentSnapshot.version,
        downloadUrl: event.payload.downloadUrl ?? currentSnapshot.downloadUrl,
        notes: event.payload.notes ?? currentSnapshot.notes,
      });
    },
  );

  void listenChannel<IUpdateProgress>("app:auto-update-progress", (event) => {
    if (!event.payload) return;
    emitSnapshot({
      ...currentSnapshot,
      status: "downloading",
      percent: event.payload.percent,
    });
  });

  void listenChannel<{ version?: string; notes?: string[] }>(
    "app:auto-update-downloaded",
    (event) => {
      emitSnapshot({
        ...currentSnapshot,
        status: "downloaded",
        percent: 100,
        version: event.payload?.version ?? currentSnapshot.version,
        notes: event.payload?.notes ?? currentSnapshot.notes,
      });
    },
  );

  void listenChannel<IAutoUpdateConfiguration>("app:update-config-changed", (event) => {
    if (!event.payload) return;
    emitSnapshot({
      ...currentSnapshot,
      config: event.payload,
    });
  });
}

export async function hydrateUpdateSnapshot(): Promise<IUpdateSnapshot> {
  if (!hasBridge()) return currentSnapshot;
  if (hydratePromise) return hydratePromise;
  hydratePromise = invokeChannel<IUpdateSnapshot>("app:auto-update-state")
    .then((snap) => {
      if (snap && typeof snap === "object" && "status" in snap) {
        emitSnapshot(snap);
      }
      return currentSnapshot;
    })
    .catch(() => currentSnapshot)
    .finally(() => {
      hydratePromise = null;
    });
  return hydratePromise;
}

export async function checkForUpdates(): Promise<IUpdateSnapshot> {
  const snap = await invokeChannel<IUpdateSnapshot>("app:check-updates");
  if (snap && typeof snap === "object" && "status" in snap) {
    emitSnapshot(snap);
  }
  return currentSnapshot;
}

export async function downloadAvailableUpdate(): Promise<IUpdateActionResult> {
  const res = await invokeChannel<IUpdateActionResult>("app:download-update");
  if (res?.snapshot) emitSnapshot(res.snapshot);
  return res ?? { ok: false, error: "Update download failed" };
}

export async function installDownloadedUpdate(): Promise<IUpdateActionResult> {
  const res = await invokeChannel<IUpdateActionResult>("app:install-updates");
  if (res?.snapshot) emitSnapshot(res.snapshot);
  return res ?? { ok: false, error: "Update install failed" };
}

export async function setUpdateConfiguration(
  patch: IUpdateConfigPatch,
): Promise<{ ok: boolean; config: IAutoUpdateConfiguration; snapshot: IUpdateSnapshot }> {
  const res = await invokeChannel<{ ok: boolean; config: IAutoUpdateConfiguration; snapshot: IUpdateSnapshot }>(
    "app:update-config-set",
    patch,
  );
  if (res?.snapshot) {
    emitSnapshot(res.snapshot);
  } else if (res?.config) {
    emitSnapshot({ ...currentSnapshot, config: res.config });
  }
  return res;
}
