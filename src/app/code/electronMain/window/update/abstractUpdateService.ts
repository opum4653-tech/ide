/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { EventEmitter } from "node:events";
import { createMainLogger, type MainLogger } from "@app/loggingMain";
import {
  compareSemver,
  DisablementReason,
  State,
  StateType,
  UpdateType,
  type IAutoUpdateConfiguration,
  type IUpdate,
  type IUpdateProgress,
  type IUpdateService,
  type UpdateMode,
  type UpdateState,
} from "../../../../platform/environment/common/update";
import {
  buildAutoUpdateConfiguration,
  createSqliteUpdateConfigStore,
  resolveConfiguredUpdateUrl,
  type IUpdateConfigStore,
  type IUpdateSettingsData,
} from "./updateConfig";

export interface AbstractUpdateServiceOptions {
  readonly currentVersion: string;
  readonly manifestUrl?: string;
  readonly isPackaged?: boolean;
  readonly initialDelayMs?: number;
  readonly pollIntervalMs?: number;
  readonly configStore?: IUpdateConfigStore;
  readonly fetchImpl?: typeof fetch;
  readonly logger?: MainLogger;
}

interface RawUpdateManifest {
  version?: string;
  productVersion?: string;
  url?: string;
  downloadUrl?: string;
  sha256hash?: string;
  timestamp?: number;
  notes?: string[];
}

const DEFAULT_INITIAL_DELAY_MS = 30_000;
const DEFAULT_POLL_INTERVAL_MS = 3_600 * 1_000;

export abstract class AbstractUpdateService implements IUpdateService {
  private readonly emitter = new EventEmitter();
  protected readonly log: MainLogger;
  protected readonly currentVersion: string;
  protected readonly manifestUrlOverride?: string;
  protected readonly isPackagedApp: boolean;
  protected readonly initialDelayMs: number;
  protected readonly pollIntervalMs: number;
  protected readonly configStore: IUpdateConfigStore;
  protected readonly fetchImpl: typeof fetch;

  private _state: UpdateState = State.Uninitialized;
  private settings: IUpdateSettingsData;
  private url?: string;
  private initialTimer: ReturnType<typeof setTimeout> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private activeCheck: Promise<void> | null = null;
  private activeDownload: Promise<void> | null = null;
  private disposed = false;

  constructor(options: AbstractUpdateServiceOptions) {
    this.log = options.logger ?? createMainLogger({ name: "update-service" });
    this.currentVersion = options.currentVersion;
    this.manifestUrlOverride = options.manifestUrl;
    this.isPackagedApp = options.isPackaged ?? true;
    this.initialDelayMs = options.initialDelayMs ?? DEFAULT_INITIAL_DELAY_MS;
    this.pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    this.configStore = options.configStore ?? createSqliteUpdateConfigStore();
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.settings = this.configStore.read();
    this.url = this.buildUpdateFeedUrl();
  }

  get state(): UpdateState {
    return this._state;
  }

  protected setState(nextState: UpdateState): void {
    this._state = nextState;
    this.emitter.emit("state", nextState);
  }

  protected emitProgress(progress: IUpdateProgress): void {
    this.emitter.emit("progress", progress);
  }

  onDidChangeState(listener: (state: UpdateState) => void): () => void {
    this.emitter.on("state", listener);
    return () => this.emitter.off("state", listener);
  }

  onDidDownloadProgress(listener: (progress: IUpdateProgress) => void): () => void {
    this.emitter.on("progress", listener);
    return () => this.emitter.off("progress", listener);
  }

  getConfiguration(): IAutoUpdateConfiguration {
    return buildAutoUpdateConfiguration({
      settings: this.settings,
      updateUrl: this.url,
    });
  }

  async initialize(): Promise<void> {
    if (this.disposed) return;
    this.url = this.buildUpdateFeedUrl();
    this.settings = this.configStore.read();
    this.applyConfigurationState(true);
  }

  async setUpdateMode(mode: UpdateMode): Promise<IAutoUpdateConfiguration> {
    this.settings = this.configStore.write({
      ...this.settings,
      mode,
    });
    this.applyConfigurationState(false);
    return this.getConfiguration();
  }

  async setAutoDownload(enabled: boolean): Promise<IAutoUpdateConfiguration> {
    this.settings = this.configStore.write({
      ...this.settings,
      enableAutoDownload: enabled,
    });
    this.emitter.emit("state", this._state);
    return this.getConfiguration();
  }

  protected buildUpdateFeedUrl(): string | undefined {
    return resolveConfiguredUpdateUrl(this.manifestUrlOverride);
  }

  private clearTimers(): void {
    if (this.initialTimer) {
      clearTimeout(this.initialTimer);
      this.initialTimer = null;
    }
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private applyConfigurationState(scheduleStartupCheck: boolean): void {
    this.clearTimers();

    if (this.settings.mode === "none") {
      this.setState(State.Disabled(DisablementReason.ManuallyDisabled));
      return;
    }

    if (!this.url) {
      this.setState(State.Disabled(DisablementReason.MissingConfiguration));
      return;
    }

    if (
      this._state.type === StateType.Uninitialized ||
      this._state.type === StateType.Disabled
    ) {
      this.setState(State.Idle(this.getUpdateType()));
    } else {
      this.emitter.emit("state", this._state);
    }

    if (!this.isPackagedApp) {
      return;
    }

    if (this.settings.mode === "manual") {
      return;
    }

    if (scheduleStartupCheck && (this.settings.mode === "default" || this.settings.mode === "start")) {
      this.initialTimer = setTimeout(() => {
        this.initialTimer = null;
        void this.checkForUpdates(false);
      }, this.initialDelayMs);
    }

    if (this.settings.mode === "default") {
      this.pollTimer = setInterval(() => {
        void this.checkForUpdates(false);
      }, this.pollIntervalMs);
    }
  }

  async checkForUpdates(explicit: boolean): Promise<void> {
    if (this.disposed) return;

    if (this.settings.mode === "none") {
      this.setState(State.Disabled(DisablementReason.ManuallyDisabled));
      return;
    }

    if (!this.url) {
      this.setState(State.Disabled(DisablementReason.MissingConfiguration));
      return;
    }

    if (!explicit && !this.isPackagedApp) {
      return;
    }

    if (
      this._state.type === StateType.Downloading ||
      this._state.type === StateType.Downloaded ||
      this._state.type === StateType.Updating ||
      this._state.type === StateType.Ready
    ) {
      return;
    }

    if (this.activeCheck) return this.activeCheck;

    this.activeCheck = (async () => {
      try {
        await this.doCheckForUpdates(explicit);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        this.log.error({ err: message }, "update check failed");
        this.setState(State.Idle(this.getUpdateType(), message));
      } finally {
        this.activeCheck = null;
      }
    })();

    return this.activeCheck;
  }

  protected async doCheckForUpdates(explicit: boolean): Promise<void> {
    if (!this.url) {
      this.setState(State.Disabled(DisablementReason.MissingConfiguration));
      return;
    }

    this.setState(State.CheckingForUpdates(explicit));

    const response = await this.fetchImpl(this.url, {
      headers: { Accept: "application/json" },
    });
    if (response.status === 204) {
      this.setState(State.Idle(this.getUpdateType()));
      return;
    }
    if (!response.ok) {
      throw new Error(`Update manifest returned HTTP ${response.status}`);
    }

    const raw = (await response.json()) as RawUpdateManifest;
    const remoteVersion = raw.productVersion ?? raw.version;
    if (!remoteVersion || compareSemver(remoteVersion, this.currentVersion) <= 0) {
      this.log.info({ current: this.currentVersion }, "update-not-available");
      this.setState(State.Idle(this.getUpdateType()));
      return;
    }

    const update: IUpdate = {
      version: raw.version ?? remoteVersion,
      productVersion: raw.productVersion ?? remoteVersion,
      url: raw.url ?? raw.downloadUrl,
      sha256hash: raw.sha256hash,
      timestamp: raw.timestamp,
      notes: Array.isArray(raw.notes) ? raw.notes : undefined,
    };

    this.log.info({ current: this.currentVersion, latest: remoteVersion }, "update-available");
    this.setState(State.AvailableForDownload(update));

    if (this.settings.enableAutoDownload && !explicit && update.url) {
      await this.downloadUpdate(false);
    }
  }

  async downloadUpdate(explicit = true): Promise<void> {
    if (this.disposed) return;
    if (this._state.type !== StateType.AvailableForDownload) return;
    const update = this._state.update;
    if (this.activeDownload) return this.activeDownload;

    this.activeDownload = (async () => {
      this.setState(State.Downloading(update, explicit));
      try {
        await this.doDownloadUpdate(update, explicit);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        this.log.error({ err: message }, "update download failed");
        this.setState(State.Idle(this.getUpdateType(), message));
      } finally {
        this.activeDownload = null;
      }
    })();

    return this.activeDownload;
  }

  async applyUpdate(): Promise<void> {
    if (this._state.type !== StateType.Downloaded) return;
    await this.doApplyUpdate(this._state.update);
  }

  async quitAndInstall(): Promise<void> {
    if (this._state.type === StateType.Downloaded) {
      await this.doApplyUpdate(this._state.update);
    }
    if (this._state.type !== StateType.Ready) return;
    await this.doQuitAndInstall(this._state.update);
  }

  async isLatestVersion(): Promise<boolean | undefined> {
    if (!this.url || this.settings.mode === "none") return undefined;
    try {
      const response = await this.fetchImpl(this.url, {
        headers: { Accept: "application/json" },
      });
      if (response.status === 204) return true;
      if (!response.ok) return undefined;
      const raw = (await response.json()) as RawUpdateManifest;
      const remoteVersion = raw.productVersion ?? raw.version;
      if (!remoteVersion) return true;
      return compareSemver(remoteVersion, this.currentVersion) <= 0;
    } catch {
      return undefined;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.clearTimers();
    this.emitter.removeAllListeners();
  }

  protected abstract getUpdateType(): UpdateType;
  protected abstract doDownloadUpdate(update: IUpdate, explicit: boolean): Promise<void>;
  protected abstract doApplyUpdate(update: IUpdate): Promise<void>;
  protected abstract doQuitAndInstall(update: IUpdate): Promise<void>;
}
