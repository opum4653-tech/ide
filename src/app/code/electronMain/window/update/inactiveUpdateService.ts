/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { EventEmitter } from "node:events";
import {
  DisablementReason,
  State,
  type IAutoUpdateConfiguration,
  type IUpdateService,
  type UpdateMode,
  type UpdateState,
} from "../../../../platform/environment/common/update";
import {
  buildAutoUpdateConfiguration,
  createSqliteUpdateConfigStore,
  resolveConfiguredUpdateUrl,
  type IUpdateConfigStore,
} from "./updateConfig";

export class InactiveUpdateService implements IUpdateService {
  private readonly emitter = new EventEmitter();
  private readonly configStore: IUpdateConfigStore;
  private readonly manifestUrl?: string;
  private _state: UpdateState;

  constructor(options: {
    configStore?: IUpdateConfigStore;
    manifestUrl?: string;
    reason?: DisablementReason;
  } = {}) {
    this.configStore = options.configStore ?? createSqliteUpdateConfigStore();
    this.manifestUrl = options.manifestUrl;
    this._state = State.Disabled(options.reason ?? DisablementReason.DisabledByEnvironment);
  }

  get state(): UpdateState {
    return this._state;
  }

  onDidChangeState(listener: (state: UpdateState) => void): () => void {
    this.emitter.on("state", listener);
    return () => this.emitter.off("state", listener);
  }

  async initialize(): Promise<void> {
    this.emitter.emit("state", this._state);
  }

  async checkForUpdates(): Promise<void> {
    this.emitter.emit("state", this._state);
  }

  async downloadUpdate(): Promise<void> {}

  async applyUpdate(): Promise<void> {}

  async quitAndInstall(): Promise<void> {}

  async isLatestVersion(): Promise<boolean | undefined> {
    return undefined;
  }

  getConfiguration(): IAutoUpdateConfiguration {
    return buildAutoUpdateConfiguration({
      settings: this.configStore.read(),
      updateUrl: resolveConfiguredUpdateUrl(this.manifestUrl),
      disabledByEnvironment: true,
    });
  }

  async setUpdateMode(mode: UpdateMode): Promise<IAutoUpdateConfiguration> {
    const current = this.configStore.read();
    this.configStore.write({ ...current, mode });
    this.emitter.emit("state", this._state);
    return this.getConfiguration();
  }

  async setAutoDownload(enabled: boolean): Promise<IAutoUpdateConfiguration> {
    const current = this.configStore.read();
    this.configStore.write({ ...current, enableAutoDownload: enabled });
    this.emitter.emit("state", this._state);
    return this.getConfiguration();
  }

  dispose(): void {
    this.emitter.removeAllListeners();
  }
}
