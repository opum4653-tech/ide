/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { watch } from "node:fs";
import { stat } from "node:fs/promises";
import { type AgentHostState } from "../../../../../../../packages/agents/main/src/core/stateShape";

export type ScheduleProfileReload = () => void;
export type ProfileResourceWatchPaths = () => string[];

export function stopProfileWatchers(state: AgentHostState): void {
  if (state.profileReloadTimer) clearTimeout(state.profileReloadTimer);
  state.profileReloadTimer = null;
  for (const watcher of state.profileWatchers) watcher.close();
  state.profileWatchers = [];
}

export async function startProfileWatchers(
  state: AgentHostState,
  scheduleProfileReload: ScheduleProfileReload,
  profileResourceWatchPaths: ProfileResourceWatchPaths,
): Promise<void> {
  stopProfileWatchers(state);
  const targets = profileResourceWatchPaths();
  const probes = await Promise.all(
    targets.map(async (target) => {
      try {
        const stats = await stat(target);
        return { target, stats };
      } catch {
        return { target, stats: null };
      }
    }),
  );
  for (const { target, stats } of probes) {
    if (!stats) continue;
    try {
      state.profileWatchers.push(watch(target, { persistent: false, recursive: stats.isDirectory() }, () => scheduleProfileReload()));
    } catch (error) {
      console.warn(`[app] failed to watch ${target}:`, error);
    }
  }
}
