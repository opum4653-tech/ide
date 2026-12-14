/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { product } from "@app/product";
import { loadWorktreeBootstrapConfig, planWorktreeRaceBranches } from "../worktreerace";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("worktreerace extension", () => {
  it("loads workspace worktrees.json bootstrap config and creates deterministic candidate branches", async () => {
    const repo = mkdtempSync(join(tmpdir(), "wt-race-"));
    tempDirs.push(repo);
    mkdirSync(join(repo, product.dataFolderName), { recursive: true });
    writeFileSync(
      join(repo, product.dataFolderName, "worktrees.json"),
      JSON.stringify({ setup: ["pnpm install --offline"], copyFiles: [".env"] }),
      "utf8",
    );

    const cfg = await loadWorktreeBootstrapConfig(repo);
    expect(cfg.setupCommands).toEqual(["pnpm install --offline"]);
    expect(cfg.copyFiles).toEqual([".env"]);

    const branches = planWorktreeRaceBranches("Fix Auth Redirect", 3);
    expect(branches).toHaveLength(3);
    expect(branches[0]!.branchName).toMatch(/^app\/race-fix-auth-redirect-/);
  });
});
