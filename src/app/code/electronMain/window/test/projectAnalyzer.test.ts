/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { terminateComputeWorker } from "../../../../platform/files/node/computeWorkerHost";
import { analyzeWorkspaceProject, getWorkspaceAnalysisStatus, invalidateWorkspaceAnalysis, type WorkspaceAnalysisSnapshot } from "../projectAnalyzer";

const tempDirs: string[] = [];

function makeTempWorkspace(): string {
  const dir = mkdtempSync(join(tmpdir(), "app-analyzer-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    invalidateWorkspaceAnalysis(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});

afterAll(async () => {
  await terminateComputeWorker();
});

describe("projectAnalyzer", () => {
  it("transitions from analyzing -> analyzed inside background worker and ignores node_modules", async () => {
    const root = makeTempWorkspace();
    mkdirSync(join(root, "src"), { recursive: true });
    mkdirSync(join(root, "node_modules", "pkg"), { recursive: true });
    writeFileSync(
      join(root, "package.json"),
      JSON.stringify({
        name: "sample-app-app",
        dependencies: { react: "^18.0.0" },
        devDependencies: { typescript: "^5.6.0", vitest: "^2.0.0" },
      }),
      "utf8",
    );
    writeFileSync(join(root, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n", "utf8");
    writeFileSync(join(root, "src", "index.ts"), "export const hello = 1;\n", "utf8");
    writeFileSync(join(root, "src", "App.tsx"), "export function App() { return null; }\n", "utf8");
    writeFileSync(join(root, "node_modules", "pkg", "ignored.js"), "module.exports = 1;\n", "utf8");

    expect(getWorkspaceAnalysisStatus(root).phase).toBe("idle");

    const seenPhases: string[] = [];
    const snapshots: WorkspaceAnalysisSnapshot[] = [];
    const result = await analyzeWorkspaceProject(root, {
      onProgress: (snap) => {
        seenPhases.push(snap.phase);
        snapshots.push(snap);
      },
    });

    expect(seenPhases).toEqual(["analyzing", "analyzed"]);
    expect(result.phase).toBe("analyzed");
    expect(result.projectName).toBe("sample-app-app");
    expect(result.packageManager).toBe("pnpm");
    expect(result.stack).toContain("React");
    expect(result.stack).toContain("TypeScript");
    expect(result.fileCount).toBe(4);
    expect(result.languages[0]).toEqual({ name: "TypeScript", count: 2 });
    expect(getWorkspaceAnalysisStatus(root).phase).toBe("analyzed");
  });

  it("reports error phase cleanly for missing directory without throwing", async () => {
    const missing = join(tmpdir(), `app-missing-${Date.now()}`);
    const result = await analyzeWorkspaceProject(missing);
    expect(result.phase).toBe("error");
    expect(result.error).toBeTruthy();
  });
});
