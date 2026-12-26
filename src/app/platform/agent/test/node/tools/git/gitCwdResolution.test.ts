/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveGitExecutionCwd } from "../../../../node/tools/git/core/exec";

describe("git tool runtime cwd resolution", () => {
  let tempRoot: string | null = null;

  afterEach(() => {
    if (tempRoot) {
      rmSync(tempRoot, { recursive: true, force: true });
      tempRoot = null;
    }
  });

  it("prefers runtime ctx.cwd over stale baseCwd and safely narrows to requested subdirectory", () => {
    tempRoot = mkdtempSync(join(tmpdir(), "ninsor-git-cwd-"));
    const staleDir = join(tempRoot, "stale");
    const activeWorkspace = join(tempRoot, "project");
    const nestedApp = join(activeWorkspace, "website");
    mkdirSync(staleDir, { recursive: true });
    mkdirSync(nestedApp, { recursive: true });
    writeFileSync(join(nestedApp, "composer.json"), "{}", "utf8");

    expect(resolveGitExecutionCwd({ cwd: activeWorkspace }, staleDir)).toBe(activeWorkspace);
    expect(resolveGitExecutionCwd({ cwd: activeWorkspace }, staleDir, "website")).toBe(nestedApp);
    expect(resolveGitExecutionCwd(undefined, staleDir)).toBe(staleDir);
    expect(() => resolveGitExecutionCwd({ cwd: activeWorkspace }, staleDir, "../stale")).toThrow(
      /escapes workspace root/i,
    );
  });
});
