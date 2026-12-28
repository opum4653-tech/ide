/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { workspaceSearch } from "../../../node/resources/workspaceSearch";

describe("workspaceSearch", () => {
  let cwd: string | undefined;

  afterEach(async () => {
    if (cwd) await rm(cwd, { recursive: true, force: true });
    cwd = undefined;
  });

  it("uses the bundled ripgrep binary to find untracked workspace files", async () => {
    cwd = await mkdtemp(join(tmpdir(), "app-workspace-search-"));
    await mkdir(join(cwd, "src"), { recursive: true });
    await writeFile(join(cwd, "src", "AgentRunner.ts"), "export const ready = true;\n");

    const result = await workspaceSearch("agentr", { cwd });

    expect(result.source).toBe("rg");
    expect(result.hits.map((hit) => hit.path)).toContain("src/AgentRunner.ts");
  });
});
