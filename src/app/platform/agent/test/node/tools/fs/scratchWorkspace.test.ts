/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveToolPath } from "../../../../node/tools/fs/workspace/paths";
import {
  cleanupSessionScratchDir,
  ensureSessionScratchDir,
  getAgentScratchRoot,
} from "../../../../node/tools/fs/workspace/scratchWorkspace";

describe("scratchWorkspace + resolveToolPath confinement", () => {
  const prevEnv = process.env.APP_AGENT_DIR;
  let tempRoot: string | null = null;

  afterEach(() => {
    if (prevEnv === undefined) delete process.env.APP_AGENT_DIR;
    else process.env.APP_AGENT_DIR = prevEnv;
    if (tempRoot) {
      rmSync(tempRoot, { recursive: true, force: true });
      tempRoot = null;
    }
  });

  it("allows reading/writing scripts inside session scratchRoot while blocking arbitrary external paths", () => {
    tempRoot = mkdtempSync(join(tmpdir(), "ninsor-scratch-"));
    const workspaceRoot = join(tempRoot, "repo");
    const externalDir = join(tempRoot, "outside");
    process.env.APP_AGENT_DIR = join(tempRoot, ".ninsor");

    const sessionScratch = ensureSessionScratchDir("sess-123");
    expect(sessionScratch.startsWith(getAgentScratchRoot())).toBe(true);
    const scriptFile = join(sessionScratch, "audit.mjs");
    writeFileSync(scriptFile, "console.log('ok');", "utf8");

    expect(resolveToolPath(workspaceRoot, scriptFile)).toBe(scriptFile);
    expect(() => resolveToolPath(workspaceRoot, join(externalDir, "secret.txt"))).toThrow(/escapes workspace root/i);

    cleanupSessionScratchDir("sess-123");
    expect(existsSync(sessionScratch)).toBe(false);
  });
});
