/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import rawChangelog from "../../../docs/changelog.md?raw";

import { parseChangelog, type ChangelogItem, type ChangelogRelease } from "./parseChangelog";

export type { ChangelogItem, ChangelogRelease };

export const APP_RELEASES: readonly ChangelogRelease[] = parseChangelog(rawChangelog, {
  maxReleases: 4,
  maxItems: 6,
});

export function releaseFor(version: string): ChangelogRelease | undefined {
  return APP_RELEASES.find((release) => release.version === version);
}

export function latestKnownRelease(): ChangelogRelease | undefined {
  return APP_RELEASES[0];
}

export interface WhatsNewDecision {
  show: boolean;
  release?: ChangelogRelease;
}

/**
 * 判定是否要展示"本次更新"摘要。
 *
 * @param appVersion   当前应用版本(`package.json` 的 version)
 * @param lastSeenVersion 用户上次看过的版本(localStorage);从未看过传 undefined
 */
export function decideWhatsNew(
  appVersion: string,
  lastSeenVersion: string | null | undefined,
): WhatsNewDecision {
  const release = releaseFor(appVersion) ?? latestKnownRelease();
  if (!release) return { show: false };
  if (lastSeenVersion === release.version) return { show: false };

  if (!lastSeenVersion) return { show: false, release };
  return { show: true, release };
}

export const WHATS_NEW_STORAGE_KEY = "ninide.whats-new.lastSeen";
