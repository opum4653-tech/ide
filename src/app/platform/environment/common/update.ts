/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Pure TypeScript update contracts modeled on VS Code's `src/vs/platform/update/common/update.ts`.
 * Zero Node.js or Electron imports so browser, preload, main, and test targets share one source of truth.
 */

export const enum StateType {
  Uninitialized = "uninitialized",
  Disabled = "disabled",
  Idle = "idle",
  CheckingForUpdates = "checking for updates",
  AvailableForDownload = "available for download",
  Downloading = "downloading",
  Downloaded = "downloaded",
  Updating = "updating",
  Ready = "ready",
  Overwriting = "overwriting",
}

export const enum UpdateType {
  Setup = 0,
  Archive = 1,
  Snap = 2,
  Darwin = 3,
}

export const enum DisablementReason {
  NotBuilt = 0,
  DisabledByEnvironment = 1,
  ManuallyDisabled = 2,
  MissingConfiguration = 3,
  InvalidConfiguration = 4,
  RunningAsAdmin = 5,
}

export type UpdateMode = "default" | "start" | "manual" | "none";

export interface IUpdate {
  readonly version: string;
  readonly productVersion?: string;
  readonly timestamp?: number;
  readonly url?: string;
  readonly sha256hash?: string;
  readonly notes?: readonly string[];
}

export type UninitializedState = { readonly type: StateType.Uninitialized };
export type DisabledState = { readonly type: StateType.Disabled; readonly reason: DisablementReason };
export type IdleState = { readonly type: StateType.Idle; readonly updateType: UpdateType; readonly error?: string };
export type CheckingForUpdatesState = { readonly type: StateType.CheckingForUpdates; readonly explicit: boolean };
export type AvailableForDownloadState = { readonly type: StateType.AvailableForDownload; readonly update: IUpdate };
export type DownloadingState = { readonly type: StateType.Downloading; readonly update?: IUpdate; readonly explicit: boolean; readonly overwrite: boolean };
export type DownloadedState = { readonly type: StateType.Downloaded; readonly update: IUpdate; readonly explicit: boolean; readonly overwrite: boolean };
export type UpdatingState = { readonly type: StateType.Updating; readonly update: IUpdate };
export type ReadyState = { readonly type: StateType.Ready; readonly update: IUpdate };
export type OverwritingState = { readonly type: StateType.Overwriting; readonly update: IUpdate; readonly explicit: boolean };

export type UpdateState =
  | UninitializedState
  | DisabledState
  | IdleState
  | CheckingForUpdatesState
  | AvailableForDownloadState
  | DownloadingState
  | DownloadedState
  | UpdatingState
  | ReadyState
  | OverwritingState;

export const State = {
  Uninitialized: { type: StateType.Uninitialized } as UninitializedState,
  Disabled: (reason: DisablementReason): DisabledState => ({ type: StateType.Disabled, reason }),
  Idle: (updateType: UpdateType, error?: string): IdleState => ({ type: StateType.Idle, updateType, error }),
  CheckingForUpdates: (explicit: boolean): CheckingForUpdatesState => ({ type: StateType.CheckingForUpdates, explicit }),
  AvailableForDownload: (update: IUpdate): AvailableForDownloadState => ({ type: StateType.AvailableForDownload, update }),
  Downloading: (update?: IUpdate, explicit = false, overwrite = false): DownloadingState => ({
    type: StateType.Downloading,
    update,
    explicit,
    overwrite,
  }),
  Downloaded: (update: IUpdate, explicit = false, overwrite = false): DownloadedState => ({
    type: StateType.Downloaded,
    update,
    explicit,
    overwrite,
  }),
  Updating: (update: IUpdate): UpdatingState => ({ type: StateType.Updating, update }),
  Ready: (update: IUpdate): ReadyState => ({ type: StateType.Ready, update }),
  Overwriting: (update: IUpdate, explicit = false): OverwritingState => ({
    type: StateType.Overwriting,
    update,
    explicit,
  }),
};

export interface IUpdateProgress {
  readonly downloadedBytes: number;
  readonly totalBytes?: number;
  readonly percent: number;
}

export interface IAutoUpdateConfiguration {
  readonly mode: UpdateMode;
  readonly enableAutoDownload: boolean;
  readonly configured: boolean;
  readonly disablementReason?: DisablementReason;
}

export interface IUpdateConfigPatch {
  readonly mode?: UpdateMode;
  readonly enableAutoDownload?: boolean;
}

export type LegacyUpdateStatus =
  | "idle"
  | "disabled"
  | "checking"
  | "available"
  | "not-available"
  | "downloading"
  | "downloaded"
  | "updating"
  | "ready"
  | "error";

export interface IUpdateSnapshot {
  readonly status: LegacyUpdateStatus;
  readonly state: UpdateState;
  readonly config: IAutoUpdateConfiguration;
  readonly currentVersion: string;
  readonly version?: string;
  readonly percent?: number;
  readonly error?: string;
  readonly downloadUrl?: string;
  readonly notes?: readonly string[];
  readonly timestamp?: number;
  readonly explicit?: boolean;
}

export interface IUpdateActionResult {
  readonly ok: boolean;
  readonly error?: string;
  readonly snapshot?: IUpdateSnapshot;
}

export interface IUpdateService {
  readonly state: UpdateState;
  readonly onDidChangeState: (listener: (state: UpdateState) => void) => () => void;
  readonly onDidDownloadProgress?: (listener: (progress: IUpdateProgress) => void) => () => void;
  initialize(): Promise<void>;
  checkForUpdates(explicit: boolean): Promise<void>;
  downloadUpdate(explicit?: boolean): Promise<void>;
  applyUpdate(): Promise<void>;
  quitAndInstall(): Promise<void>;
  isLatestVersion(): Promise<boolean | undefined>;
  getConfiguration(): IAutoUpdateConfiguration;
  setUpdateMode(mode: UpdateMode): Promise<IAutoUpdateConfiguration>;
  setAutoDownload(enabled: boolean): Promise<IAutoUpdateConfiguration>;
  dispose(): void;
}

export function isUpdateMode(value: unknown): value is UpdateMode {
  return value === "default" || value === "start" || value === "manual" || value === "none";
}

export function compareSemver(a: string, b: string): number {
  const cleanA = a.replace(/^v/i, "").split("-")[0] ?? "";
  const cleanB = b.replace(/^v/i, "").split("-")[0] ?? "";
  const pa = cleanA.split(".").map((n) => Number.parseInt(n, 10) || 0);
  const pb = cleanB.split(".").map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(3, pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export function toUpdateSnapshot(opts: {
  state: UpdateState;
  config: IAutoUpdateConfiguration;
  currentVersion: string;
  progress?: IUpdateProgress;
  checkedUpToDate?: boolean;
  explicit?: boolean;
}): IUpdateSnapshot {
  const { state, config, currentVersion, progress, checkedUpToDate, explicit } = opts;

  switch (state.type) {
    case StateType.Uninitialized:
      return { status: "idle", state, config, currentVersion, explicit };
    case StateType.Disabled:
      return {
        status: "disabled",
        state,
        config,
        currentVersion,
        explicit,
      };
    case StateType.Idle:
      if (state.error) {
        return {
          status: "error",
          state,
          config,
          currentVersion,
          error: state.error,
          explicit,
        };
      }
      return {
        status: checkedUpToDate ? "not-available" : "idle",
        state,
        config,
        currentVersion,
        version: checkedUpToDate ? currentVersion : undefined,
        explicit,
      };
    case StateType.CheckingForUpdates:
      return {
        status: "checking",
        state,
        config,
        currentVersion,
        explicit: state.explicit,
      };
    case StateType.AvailableForDownload:
      return {
        status: "available",
        state,
        config,
        currentVersion,
        version: state.update.productVersion ?? state.update.version,
        downloadUrl: state.update.url,
        notes: state.update.notes,
        timestamp: state.update.timestamp,
        explicit,
      };
    case StateType.Downloading:
      return {
        status: "downloading",
        state,
        config,
        currentVersion,
        version: state.update?.productVersion ?? state.update?.version,
        percent: progress ? progress.percent : 0,
        downloadUrl: state.update?.url,
        notes: state.update?.notes,
        explicit: state.explicit,
      };
    case StateType.Downloaded:
      return {
        status: "downloaded",
        state,
        config,
        currentVersion,
        version: state.update.productVersion ?? state.update.version,
        percent: 100,
        downloadUrl: state.update.url,
        notes: state.update.notes,
        timestamp: state.update.timestamp,
        explicit: state.explicit,
      };
    case StateType.Updating:
      return {
        status: "updating",
        state,
        config,
        currentVersion,
        version: state.update.productVersion ?? state.update.version,
        percent: 100,
        notes: state.update.notes,
        explicit,
      };
    case StateType.Ready:
      return {
        status: "ready",
        state,
        config,
        currentVersion,
        version: state.update.productVersion ?? state.update.version,
        percent: 100,
        downloadUrl: state.update.url,
        notes: state.update.notes,
        timestamp: state.update.timestamp,
        explicit,
      };
    case StateType.Overwriting:
      return {
        status: "downloading",
        state,
        config,
        currentVersion,
        version: state.update.productVersion ?? state.update.version,
        percent: progress ? progress.percent : 100,
        downloadUrl: state.update.url,
        notes: state.update.notes,
        explicit: state.explicit,
      };
  }
}
