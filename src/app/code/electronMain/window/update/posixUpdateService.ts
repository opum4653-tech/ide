/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync } from "node:fs";
import { join } from "node:path";
import { app, shell } from "electron";
import {
  State,
  UpdateType,
  type IUpdate,
  type IUpdateProgress,
} from "../../../../platform/environment/common/update";
import {
  AbstractUpdateService,
  type AbstractUpdateServiceOptions,
} from "./abstractUpdateService";
import { downloadUpdateAsset, type DownloadAssetOptions, type DownloadAssetResult } from "./updateDownloader";

export interface PosixUpdateServiceOptions extends AbstractUpdateServiceOptions {
  readonly platform?: "darwin" | "linux";
  readonly updatesDir?: string;
  readonly downloadImpl?: (opts: DownloadAssetOptions) => Promise<DownloadAssetResult>;
  readonly openExternalImpl?: (url: string) => Promise<void>;
  readonly openPathImpl?: (filePath: string) => Promise<string>;
  readonly quitAppImpl?: () => void;
}

const ARCHIVE_PATTERN = /\.(?:zip|dmg|pkg|deb|rpm|AppImage|tar\.gz|tgz)(?:[?#].*)?$/i;

export class PosixUpdateService extends AbstractUpdateService {
  private readonly platformName: "darwin" | "linux";
  private readonly updatesDir: string;
  private readonly downloadImpl: (opts: DownloadAssetOptions) => Promise<DownloadAssetResult>;
  private readonly openExternalImpl: (url: string) => Promise<void>;
  private readonly openPathImpl: (filePath: string) => Promise<string>;
  private readonly quitAppImpl: () => void;
  private downloadedPackagePath: string | null = null;

  constructor(options: PosixUpdateServiceOptions) {
    super(options);
    this.platformName = options.platform ?? (process.platform === "darwin" ? "darwin" : "linux");
    this.updatesDir = options.updatesDir ?? join(app.getPath("userData"), "updates");
    this.downloadImpl = options.downloadImpl ?? downloadUpdateAsset;
    this.openExternalImpl = options.openExternalImpl ?? ((url) => shell.openExternal(url));
    this.openPathImpl = options.openPathImpl ?? ((filePath) => shell.openPath(filePath));
    this.quitAppImpl = options.quitAppImpl ?? (() => app.quit());
  }

  protected getUpdateType(): UpdateType {
    return this.platformName === "darwin" ? UpdateType.Darwin : UpdateType.Archive;
  }

  protected async doDownloadUpdate(update: IUpdate, explicit: boolean): Promise<void> {
    if (!update.url) {
      this.setState(State.Idle(this.getUpdateType(), "No update download URL provided in manifest"));
      return;
    }

    let isArchive = false;
    try {
      isArchive = ARCHIVE_PATTERN.test(new URL(update.url).pathname);
    } catch {
      isArchive = false;
    }

    if (!isArchive) {
      await this.openExternalImpl(update.url);
      this.setState(State.Idle(this.getUpdateType()));
      return;
    }

    const result = await this.downloadImpl({
      url: update.url,
      targetDir: this.updatesDir,
      expectedSha256: update.sha256hash,
      fetchImpl: this.fetchImpl,
      onProgress: (progress: IUpdateProgress) => this.emitProgress(progress),
    });

    this.downloadedPackagePath = result.filePath;
    this.setState(State.Downloaded(update, explicit));
  }

  protected async doApplyUpdate(update: IUpdate): Promise<void> {
    this.setState(State.Updating(update));
    if (!this.downloadedPackagePath || !existsSync(this.downloadedPackagePath)) {
      throw new Error("Downloaded update package is missing");
    }
    this.setState(State.Ready(update));
  }

  protected async doQuitAndInstall(update: IUpdate): Promise<void> {
    if (this.downloadedPackagePath && existsSync(this.downloadedPackagePath)) {
      const err = await this.openPathImpl(this.downloadedPackagePath);
      if (!err) {
        this.quitAppImpl();
        return;
      }
    }
    if (update.url) {
      await this.openExternalImpl(update.url);
    }
  }
}
