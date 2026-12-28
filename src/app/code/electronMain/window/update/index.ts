/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export { AbstractUpdateService, type AbstractUpdateServiceOptions } from "./abstractUpdateService";
export { InactiveUpdateService } from "./inactiveUpdateService";
export { PosixUpdateService, type PosixUpdateServiceOptions } from "./posixUpdateService";
export {
  buildAutoUpdateConfiguration,
  computeUpdateDisablementReason,
  createMemoryUpdateConfigStore,
  createSqliteUpdateConfigStore,
  resolveConfiguredUpdateUrl,
  type IUpdateConfigStore,
  type IUpdateSettingsData,
} from "./updateConfig";
export {
  downloadUpdateAsset,
  inferAssetFileName,
  type DownloadAssetOptions,
  type DownloadAssetResult,
} from "./updateDownloader";
export {
  registerUpdateIpc,
  UPDATE_IPC_EVENT_CHANNELS,
  UPDATE_IPC_INVOKE_CHANNELS,
  type UpdateIpcHandle,
} from "./updateIpc";
export { createUpdateService, type UpdateServiceFactoryOptions } from "./updateServiceFactory";
export { isDirectWindowsInstallerUrl, WinUpdateService, type WinUpdateServiceOptions } from "./winUpdateService";
