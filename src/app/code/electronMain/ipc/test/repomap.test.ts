/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { terminateComputeWorker } from "../../../../platform/files/node/computeWorkerHost";
import { buildWorkspaceRepoMap } from "../repomap";

const tempDirs: string[] = [];

function makeTempWorkspace(): string {
  const dir = mkdtempSync(join(tmpdir(), "app-repomap-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

afterAll(async () => {
  await terminateComputeWorker();
});

describe("workspace repo map", () => {
  it("bounds analysis when identifiers are shared by many files", async () => {
    const root = makeTempWorkspace();
    const sharedDeclarations = Array.from(
      { length: 40 },
      (_, index) => `export function sharedSymbol${index}() { return sharedSymbol${index}; }`,
    ).join("\n");

    for (let index = 0; index < 500; index += 1) {
      writeFileSync(join(root, `module${index}.ts`), sharedDeclarations, "utf8");
    }

    const startedAt = Date.now();
    const result = await buildWorkspaceRepoMap(root, 20, {
      fast: true,
      maxWalkFiles: 500,
      deadlineMs: 3500,
    });

    expect(Date.now() - startedAt).toBeLessThan(8000);
    expect(result.files).toHaveLength(20);
    expect(result.files.every((file) => Number.isFinite(file.rank))).toBe(true);
  });
});
