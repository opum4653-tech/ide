/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { beforeEach, describe, expect, it } from "vitest";
import { countSplitPanes, useSplitPaneStore } from "../splitPaneController";
import {
  applySplitPanePreset,
  createOnboardingHistory,
  detectSplitPanePreset,
  moveOnboardingHistory,
  pushOnboardingRoute,
} from "../onboardingState";

describe("onboarding header navigation history", () => {
  it("tracks routes backward and forward without losing forward branch truncation semantics", () => {
    const start = createOnboardingHistory("welcome");
    const setup = pushOnboardingRoute(start, "setup");
    expect(setup).toEqual({ entries: ["welcome", "setup"], index: 1 });
    expect(pushOnboardingRoute(setup, "setup")).toBe(setup);

    const settings = pushOnboardingRoute(setup, "settings");
    expect(settings).toEqual({ entries: ["welcome", "setup", "settings"], index: 2 });

    const backToSetup = moveOnboardingHistory(settings, -1);
    expect(backToSetup.route).toBe("setup");
    expect(backToSetup.state).toEqual({ entries: ["welcome", "setup", "settings"], index: 1 });

    const backToWelcome = moveOnboardingHistory(backToSetup.state, -1);
    expect(backToWelcome.route).toBe("welcome");
    expect(moveOnboardingHistory(backToWelcome.state, -1).route).toBeNull();

    const forwardToSetup = moveOnboardingHistory(backToWelcome.state, 1);
    expect(forwardToSetup.route).toBe("setup");

    const branchHome = pushOnboardingRoute(forwardToSetup.state, "home");
    expect(branchHome).toEqual({ entries: ["welcome", "setup", "home"], index: 2 });
    expect(moveOnboardingHistory(branchHome, 1).route).toBeNull();
  });
});

describe("multi-agent split pane setup presets", () => {
  beforeEach(() => {
    useSplitPaneStore.getState().resetSinglePane(null);
  });

  it("applies and detects single, dual, and quad pane presets", () => {
    expect(detectSplitPanePreset(useSplitPaneStore.getState().root)).toBe("single");

    applySplitPanePreset("dual");
    expect(countSplitPanes(useSplitPaneStore.getState().root)).toBe(2);
    expect(detectSplitPanePreset(useSplitPaneStore.getState().root)).toBe("dual");

    applySplitPanePreset("quad");
    expect(countSplitPanes(useSplitPaneStore.getState().root)).toBe(4);
    expect(detectSplitPanePreset(useSplitPaneStore.getState().root)).toBe("quad");

    applySplitPanePreset("single");
    expect(countSplitPanes(useSplitPaneStore.getState().root)).toBe(1);
    expect(detectSplitPanePreset(useSplitPaneStore.getState().root)).toBe("single");
  });
});
