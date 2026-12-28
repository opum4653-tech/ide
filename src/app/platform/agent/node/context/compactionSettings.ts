/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DEFAULT_COMPACTION_SETTINGS, type shouldCompact } from "@earendil-works/pi-coding-agent";

type CompactionSettings = NonNullable<Parameters<typeof shouldCompact>[2]>;

export interface AppCompactionTuning {
   
  enabled: boolean;
   
  reserveTokens: number;
   
  keepRecentTokens: number;
}

export const DEFAULT_APP_COMPACTION_SETTINGS: AppCompactionTuning = Object.freeze({
  enabled: true,
  reserveTokens: 16_000,
  keepRecentTokens: 96_000,
});

function safeNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

function safeBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

export function buildAppCompactionSettings(
  tuning: Partial<AppCompactionTuning> = {},
): CompactionSettings {
  const merged: AppCompactionTuning = {
    enabled: safeBoolean(
      tuning.enabled,
      DEFAULT_APP_COMPACTION_SETTINGS.enabled,
    ),
    reserveTokens: safeNumber(
      tuning.reserveTokens,
      DEFAULT_APP_COMPACTION_SETTINGS.reserveTokens,
    ),
    keepRecentTokens: safeNumber(
      tuning.keepRecentTokens,
      DEFAULT_APP_COMPACTION_SETTINGS.keepRecentTokens,
    ),
  };

  const reserveTokens = Math.max(1_000, Math.round(merged.reserveTokens / 1_000) * 1_000);
  return {
    ...DEFAULT_COMPACTION_SETTINGS,
    enabled: merged.enabled,
    reserveTokens,
    keepRecentTokens: merged.keepRecentTokens,
  };
}
