/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { app } from "electron";
import { product } from "@app/product";
import type { IUpdateService } from "../../../platform/environment/common/update";
import { createUpdateService, registerUpdateIpc } from "./update";

export interface AutoUpdaterOptions {
  autoDownload?: boolean;
  autoInstallOnAppQuit?: boolean;
  channelPrefix?: string;
  /** Optional JSON manifest URL returning { version, productVersion?, url?, downloadUrl?, sha256hash?, notes? }. */
  manifestUrl?: string;
}

export interface AutoUpdaterHandle {
  readonly service: IUpdateService;
  trigger: () => Promise<void>;
  stop: () => void;
}

export function installAutoUpdater(opts: AutoUpdaterOptions = {}): AutoUpdaterHandle {
  const currentVersion = product.version || app.getVersion();
  const service = createUpdateService({
    currentVersion,
    manifestUrl: opts.manifestUrl,
  });

  if (typeof opts.autoDownload === "boolean") {
    void service.setAutoDownload(opts.autoDownload);
  }

  const ipcHandle = registerUpdateIpc({
    service,
    currentVersion,
    channelPrefix: opts.channelPrefix,
  });

  void service.initialize();

  return {
    service,
    trigger: () => service.checkForUpdates(true),
    stop: () => {
      ipcHandle.dispose();
      service.dispose();
    },
  };
}
