// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { deriveProjectName, mergeRecentProjects } from "../startupHistory";

describe("startupHistory", () => {
  it("derives clean folder names across Windows and POSIX paths", () => {
    expect(deriveProjectName("C:\\Users\\Sajala\\Documents\\App\\")).toBe("App");
    expect(deriveProjectName("/workspace/demo-app/")).toBe("demo-app");
  });

  it("maps and deduplicates workspaces cleanly up to limit", () => {
    const items = mergeRecentProjects(
      [
        { workspaceId: "w1", cwd: "C:\\repo\\alpha", path: "C:\\repo\\alpha", title: "Alpha", sessionCount: 0, sessionIds: [] },
        { workspaceId: "w2", cwd: "c:\\repo\\alpha\\", path: "c:\\repo\\alpha\\", title: "Alpha Dup", sessionCount: 0, sessionIds: [] },
        { workspaceId: "w3", cwd: "C:\\repo\\beta", path: "C:\\repo\\beta", title: "", sessionCount: 0, sessionIds: [] },
        { workspaceId: "w4", cwd: "C:\\repo\\gamma", path: "C:\\repo\\gamma", title: "Gamma", sessionCount: 0, sessionIds: [] },
      ],
      2,
    );
    expect(items.map((item) => item.title)).toEqual(["Alpha", "beta"]);
  });
});
