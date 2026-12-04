/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DEFAULT_COMPACTION_SETTINGS, type CompactionSettings } from "@earendil-works/pi-agent-core";

export interface NinIDECompactionTuning {
   
  enabled: boolean;
   
  reserveTokens: number;
   
  keepRecentTokens: number;
}

export const DEFAULT_NINIDE_COMPACTION_SETTINGS: NinIDECompactionTuning = Object.freeze({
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

export function buildNinIDECompactionSettings(
  tuning: Partial<NinIDECompactionTuning> = {},
): CompactionSettings {
  const merged: NinIDECompactionTuning = {
    enabled: safeBoolean(
      tuning.enabled,
      DEFAULT_NINIDE_COMPACTION_SETTINGS.enabled,
    ),
    reserveTokens: safeNumber(
      tuning.reserveTokens,
      DEFAULT_NINIDE_COMPACTION_SETTINGS.reserveTokens,
    ),
    keepRecentTokens: safeNumber(
      tuning.keepRecentTokens,
      DEFAULT_NINIDE_COMPACTION_SETTINGS.keepRecentTokens,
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
