/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { join } from "node:path";
import { openStorageSync, SettingsDocumentStore } from "@app/storage";
import { product } from "@app/product";
import {
  DisablementReason,
  isUpdateMode,
  type IAutoUpdateConfiguration,
  type UpdateMode,
} from "../../../../platform/environment/common/update";
import { resolveUserDataDir } from "../../agent/workerBridge";

const UPDATE_SETTINGS_NAMESPACE = "app:update";
const UPDATE_STORAGE_APP_VERSION = "app-update-settings";

export interface IUpdateSettingsData {
  mode: UpdateMode;
  enableAutoDownload: boolean;
}

export interface IUpdateConfigStore {
  read(): IUpdateSettingsData;
  write(next: IUpdateSettingsData): IUpdateSettingsData;
}

const DEFAULT_SETTINGS: IUpdateSettingsData = {
  mode: "default",
  enableAutoDownload: false,
};

function sanitizeSettings(raw: Record<string, unknown> | undefined): IUpdateSettingsData {
  const mode = isUpdateMode(raw?.mode) ? raw.mode : DEFAULT_SETTINGS.mode;
  const enableAutoDownload =
    typeof raw?.enableAutoDownload === "boolean"
      ? raw.enableAutoDownload
      : DEFAULT_SETTINGS.enableAutoDownload;
  return { mode, enableAutoDownload };
}

export function createSqliteUpdateConfigStore(
  resolveDbDir: () => string | null = resolveUserDataDir,
): IUpdateConfigStore {
  let cachedStore: SettingsDocumentStore | null = null;
  let memoryFallback: IUpdateSettingsData = { ...DEFAULT_SETTINGS };

  const getStore = (): SettingsDocumentStore | null => {
    if (cachedStore) return cachedStore;
    try {
      const userDataDir = resolveDbDir();
      if (!userDataDir) return null;
      const opened = openStorageSync({
        filePath: join(userDataDir, "app.sqlite"),
        appVersion: UPDATE_STORAGE_APP_VERSION,
      });
      cachedStore = new SettingsDocumentStore(opened.driver);
      return cachedStore;
    } catch {
      return null;
    }
  };

  return {
    read(): IUpdateSettingsData {
      const store = getStore();
      if (!store) return { ...memoryFallback };
      const saved = sanitizeSettings(store.get(UPDATE_SETTINGS_NAMESPACE));
      memoryFallback = { ...saved };
      return saved;
    },
    write(next: IUpdateSettingsData): IUpdateSettingsData {
      const clean: IUpdateSettingsData = {
        mode: isUpdateMode(next.mode) ? next.mode : DEFAULT_SETTINGS.mode,
        enableAutoDownload: Boolean(next.enableAutoDownload),
      };
      memoryFallback = { ...clean };
      const store = getStore();
      if (store) {
        store.set(UPDATE_SETTINGS_NAMESPACE, {
          mode: clean.mode,
          enableAutoDownload: clean.enableAutoDownload,
        });
      }
      return clean;
    },
  };
}

export function createMemoryUpdateConfigStore(
  initial: Partial<IUpdateSettingsData> = {},
): IUpdateConfigStore {
  let state: IUpdateSettingsData = {
    mode: isUpdateMode(initial.mode) ? initial.mode : DEFAULT_SETTINGS.mode,
    enableAutoDownload:
      typeof initial.enableAutoDownload === "boolean"
        ? initial.enableAutoDownload
        : DEFAULT_SETTINGS.enableAutoDownload,
  };
  return {
    read: () => ({ ...state }),
    write: (next) => {
      state = {
        mode: isUpdateMode(next.mode) ? next.mode : DEFAULT_SETTINGS.mode,
        enableAutoDownload: Boolean(next.enableAutoDownload),
      };
      return { ...state };
    },
  };
}

export function resolveConfiguredUpdateUrl(overrideUrl?: string): string | undefined {
  const candidates = [overrideUrl, process.env.APP_UPDATE_MANIFEST_URL, product.updateUrl];
  for (const raw of candidates) {
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return trimmed;
      }
    } catch {
      // Ignore malformed URLs cleanly until valid update URL is configured.
    }
  }
  return undefined;
}

export function computeUpdateDisablementReason(opts: {
  mode: UpdateMode;
  updateUrl?: string;
  disabledByEnvironment?: boolean;
}): DisablementReason | undefined {
  if (opts.disabledByEnvironment) {
    return DisablementReason.DisabledByEnvironment;
  }
  if (opts.mode === "none") {
    return DisablementReason.ManuallyDisabled;
  }
  if (!opts.updateUrl) {
    return DisablementReason.MissingConfiguration;
  }
  return undefined;
}

export function buildAutoUpdateConfiguration(opts: {
  settings: IUpdateSettingsData;
  updateUrl?: string;
  disabledByEnvironment?: boolean;
}): IAutoUpdateConfiguration {
  const disablementReason = computeUpdateDisablementReason({
    mode: opts.settings.mode,
    updateUrl: opts.updateUrl,
    disabledByEnvironment: opts.disabledByEnvironment,
  });
  return {
    mode: opts.settings.mode,
    enableAutoDownload: opts.settings.enableAutoDownload,
    configured: Boolean(opts.updateUrl),
    disablementReason,
  };
}
