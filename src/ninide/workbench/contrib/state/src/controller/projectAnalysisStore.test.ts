/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { beforeEach, describe, expect, it } from "vitest";
import { normalizeProjectAnalysisKey, useProjectAnalysisStore } from "./projectAnalysisStore";

describe("projectAnalysisStore", () => {
  beforeEach(() => {
    useProjectAnalysisStore.setState({ activeCwd: null, byCwd: {} });
  });

  it("transitions workspace from analyzing to analyzed and normalizes Windows paths", () => {
    const store = useProjectAnalysisStore.getState();
    store.setActiveCwd("C:\\Projects\\MyApp");
    store.markAnalyzing("C:\\Projects\\MyApp\\");

    const busy = store.getForCwd("c:\\projects\\myapp");
    expect(busy?.phase).toBe("analyzing");
    expect(busy?.projectName).toBe("MyApp");

    store.applySnapshot({
      cwd: "C:\\Projects\\MyApp",
      phase: "analyzed",
      projectName: "my-app",
      fileCount: 42,
      dirCount: 8,
      truncated: false,
      languages: [{ name: "TypeScript", count: 30 }],
      packageManager: "pnpm",
      stack: ["TypeScript", "React"],
      entrypoints: ["package.json", "src/index.ts"],
      git: { branch: "main", dirtyCount: 1 },
      durationMs: 120,
      analyzedAt: 1000,
    });

    const done = store.getForCwd("C:\\Projects\\MyApp");
    expect(done?.phase).toBe("analyzed");
    expect(done?.fileCount).toBe(42);
    expect(done?.git?.branch).toBe("main");
    expect(normalizeProjectAnalysisKey("C:\\Projects\\MyApp\\")).toBe("c:\\projects\\myapp");
  });
});
