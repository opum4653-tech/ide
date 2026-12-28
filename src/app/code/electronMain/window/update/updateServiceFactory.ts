/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { app } from "electron";
import { product } from "@app/product";
import {
  DisablementReason,
  type IUpdateService,
} from "../../../../platform/environment/common/update";
import { InactiveUpdateService } from "./inactiveUpdateService";
import { PosixUpdateService } from "./posixUpdateService";
import { createSqliteUpdateConfigStore, type IUpdateConfigStore } from "./updateConfig";
import { WinUpdateService } from "./winUpdateService";

export interface UpdateServiceFactoryOptions {
  readonly currentVersion?: string;
  readonly manifestUrl?: string;
  readonly isPackaged?: boolean;
  readonly disabledByEnvironment?: boolean;
  readonly platform?: NodeJS.Platform;
  readonly configStore?: IUpdateConfigStore;
  readonly fetchImpl?: typeof fetch;
  readonly initialDelayMs?: number;
  readonly pollIntervalMs?: number;
}

export function createUpdateService(options: UpdateServiceFactoryOptions = {}): IUpdateService {
  const configStore = options.configStore ?? createSqliteUpdateConfigStore();
  const disabledByEnv =
    options.disabledByEnvironment ?? process.env.APP_DISABLE_UPDATES === "1";

  if (disabledByEnv) {
    return new InactiveUpdateService({
      configStore,
      manifestUrl: options.manifestUrl,
      reason: DisablementReason.DisabledByEnvironment,
    });
  }

  const platform = options.platform ?? process.platform;
  const currentVersion = options.currentVersion ?? (product.version || app.getVersion());
  const isPackaged = options.isPackaged ?? app.isPackaged;

  const common = {
    currentVersion,
    manifestUrl: options.manifestUrl,
    isPackaged,
    configStore,
    fetchImpl: options.fetchImpl,
    initialDelayMs: options.initialDelayMs,
    pollIntervalMs: options.pollIntervalMs,
  };

  switch (platform) {
    case "win32":
      return new WinUpdateService(common);
    case "darwin":
      return new PosixUpdateService({ ...common, platform: "darwin" });
    case "linux":
      return new PosixUpdateService({ ...common, platform: "linux" });
    default:
      return new InactiveUpdateService({
        configStore,
        manifestUrl: options.manifestUrl,
        reason: DisablementReason.NotBuilt,
      });
  }
}
