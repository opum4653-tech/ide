/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { countSplitPanes, useSplitPaneStore, type SplitNode } from "./splitPaneController";

export type OnboardingRoute = "welcome" | "setup" | "home" | "settings";

export interface OnboardingHistoryState {
  entries: OnboardingRoute[];
  index: number;
}

export type SplitPaneLayoutPreset = "single" | "dual" | "quad";

export function createOnboardingHistory(initialRoute: OnboardingRoute): OnboardingHistoryState {
  return { entries: [initialRoute], index: 0 };
}

export function pushOnboardingRoute(
  state: OnboardingHistoryState,
  route: OnboardingRoute,
): OnboardingHistoryState {
  if (state.entries[state.index] === route) return state;
  const entries = state.entries.slice(0, state.index + 1);
  entries.push(route);
  return { entries, index: entries.length - 1 };
}

export function moveOnboardingHistory(
  state: OnboardingHistoryState,
  offset: -1 | 1,
): { state: OnboardingHistoryState; route: OnboardingRoute | null } {
  const nextIndex = state.index + offset;
  if (nextIndex < 0 || nextIndex >= state.entries.length) {
    return { state, route: null };
  }
  return {
    state: { ...state, index: nextIndex },
    route: state.entries[nextIndex] ?? null,
  };
}

export function detectSplitPanePreset(root: SplitNode): SplitPaneLayoutPreset {
  const count = countSplitPanes(root);
  if (count >= 3) return "quad";
  if (count === 2) return "dual";
  return "single";
}

export function applySplitPanePreset(preset: SplitPaneLayoutPreset): void {
  const store = useSplitPaneStore.getState();
  store.resetSinglePane(null);
  if (preset === "single") return;
  const firstId = useSplitPaneStore.getState().activePaneId;
  const right = useSplitPaneStore.getState().splitPane(firstId, "horizontal");
  if (preset === "quad" && right.ok && right.newPaneId) {
    useSplitPaneStore.getState().splitPane(firstId, "vertical");
    useSplitPaneStore.getState().splitPane(right.newPaneId, "vertical");
  }
}
