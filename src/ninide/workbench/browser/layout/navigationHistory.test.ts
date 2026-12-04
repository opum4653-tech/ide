/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import {
  createNavigationHistory,
  moveNavigationHistory,
  pushNavigationLocation,
  type NavigationLocation,
} from "./navigationHistory";

const home: NavigationLocation = {
  placeholderView: null,
  sessionId: null,
  settingsSection: "model",
};

describe("workbench navigation history", () => {
  it("moves back and forward through visited locations", () => {
    const page: NavigationLocation = { ...home, placeholderView: "Projects" };
    const session: NavigationLocation = { ...home, sessionId: "session-1" };
    const history = pushNavigationLocation(pushNavigationLocation(createNavigationHistory(home), page), session);

    const back = moveNavigationHistory(history, -1);
    expect(back.location).toEqual(page);
    expect(moveNavigationHistory(back.history, 1).location).toEqual(session);
  });

  it("drops forward entries when a new location is visited after going back", () => {
    const projects: NavigationLocation = { ...home, placeholderView: "Projects" };
    const settings: NavigationLocation = { ...home, placeholderView: "Settings" };
    const history = pushNavigationLocation(
      pushNavigationLocation(pushNavigationLocation(createNavigationHistory(home), projects), settings),
      { ...home, sessionId: "session-1" },
    );
    const back = moveNavigationHistory(moveNavigationHistory(history, -1).history, -1).history;
    const branched = pushNavigationLocation(back, home);

    expect(branched.entries).toEqual([home, projects, home]);
    expect(moveNavigationHistory(branched, 1).location).toBeNull();
  });

  it("does not add duplicate locations or navigate beyond either end", () => {
    const history = pushNavigationLocation(createNavigationHistory(home), home);

    expect(history.entries).toHaveLength(1);
    expect(moveNavigationHistory(history, -1).location).toBeNull();
    expect(moveNavigationHistory(history, 1).location).toBeNull();
  });
});
