/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawn } from "node:child_process";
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

export interface PlatformUpdateCallbacks {
  readonly updatesDir?: string;
  readonly downloadImpl?: (opts: DownloadAssetOptions) => Promise<DownloadAssetResult>;
  readonly openExternalImpl?: (url: string) => Promise<void>;
  readonly launchInstallerImpl?: (filePath: string, args: readonly string[]) => void;
  readonly quitAppImpl?: () => void;
}

export type WinUpdateServiceOptions = AbstractUpdateServiceOptions & PlatformUpdateCallbacks;

const DIRECT_INSTALLER_PATTERN = /\.(?:exe|msi|zip|msix)(?:[?#].*)?$/i;

export function isDirectWindowsInstallerUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return DIRECT_INSTALLER_PATTERN.test(parsed.pathname);
  } catch {
    return false;
  }
}

export class WinUpdateService extends AbstractUpdateService {
  private readonly updatesDir: string;
  private readonly downloadImpl: (opts: DownloadAssetOptions) => Promise<DownloadAssetResult>;
  private readonly openExternalImpl: (url: string) => Promise<void>;
  private readonly launchInstallerImpl: (filePath: string, args: readonly string[]) => void;
  private readonly quitAppImpl: () => void;
  private downloadedInstallerPath: string | null = null;

  constructor(options: WinUpdateServiceOptions) {
    super(options);
    this.updatesDir = options.updatesDir ?? join(app.getPath("userData"), "updates");
    this.downloadImpl = options.downloadImpl ?? downloadUpdateAsset;
    this.openExternalImpl = options.openExternalImpl ?? ((url) => shell.openExternal(url));
    this.launchInstallerImpl =
      options.launchInstallerImpl ??
      ((filePath, args) => {
        const child = spawn(filePath, [...args], { detached: true, stdio: "ignore" });
        child.on("error", () => undefined);
        child.unref();
      });
    this.quitAppImpl = options.quitAppImpl ?? (() => app.quit());
  }

  protected getUpdateType(): UpdateType {
    return UpdateType.Setup;
  }

  protected async doDownloadUpdate(update: IUpdate, explicit: boolean): Promise<void> {
    if (!update.url) {
      this.setState(State.Idle(this.getUpdateType(), "No update download URL provided in manifest"));
      return;
    }

    if (!isDirectWindowsInstallerUrl(update.url)) {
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

    this.downloadedInstallerPath = result.filePath;
    this.setState(State.Downloaded(update, explicit));
  }

  protected async doApplyUpdate(update: IUpdate): Promise<void> {
    this.setState(State.Updating(update));
    if (!this.downloadedInstallerPath || !existsSync(this.downloadedInstallerPath)) {
      throw new Error("Staged update installer could not be found on disk");
    }
    this.setState(State.Ready(update));
  }

  protected async doQuitAndInstall(update: IUpdate): Promise<void> {
    const installerPath = this.downloadedInstallerPath;
    if (!installerPath || !existsSync(installerPath)) {
      if (update.url) {
        await this.openExternalImpl(update.url);
      }
      return;
    }
    const isExe = /\.exe$/i.test(installerPath);
    const args = isExe ? ["/SILENT", "/CLOSEAPPLICATIONS", "/RESTARTAPPLICATIONS"] : [];
    this.launchInstallerImpl(installerPath, args);
    this.quitAppImpl();
  }
}
