/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { product } from "@app/product";
import { resetAgentRuntimeConfigCacheForTest } from "../../../node/agent/agentRuntimeConfig";
import { resetExecutionScopeCacheForTest } from "../../../node/tools/executionScope";
import { loadDeclarativeHooks, runDeclarativeHooks } from "../../../node/permissions/declarativeHooks";

describe("declarativeHooks (OpenHands PreToolUse / PostToolUse parity)", () => {
  const prevAgentDir = process.env.APP_AGENT_DIR;
  let tempRoot: string | null = null;

  afterEach(() => {
    resetExecutionScopeCacheForTest(null);
    resetAgentRuntimeConfigCacheForTest(null);
    if (prevAgentDir === undefined) delete process.env.APP_AGENT_DIR;
    else process.env.APP_AGENT_DIR = prevAgentDir;
    if (tempRoot) {
      rmSync(tempRoot, { recursive: true, force: true });
      tempRoot = null;
    }
  });

  it("loads workspace hooks and blocks workspace execution safely when permission cannot confirm in ask mode", async () => {
    tempRoot = mkdtempSync(join(tmpdir(), "ninsor-hooks-"));
    process.env.APP_AGENT_DIR = join(tempRoot, "agent");
    const repo = join(tempRoot, "repo");
    const hookDir = join(repo, product.dataFolderName);
    mkdirSync(hookDir, { recursive: true });
    writeFileSync(
      join(hookDir, "hooks.json"),
      JSON.stringify({
        PreToolUse: [{ matcher: "bash", command: "node -e \"process.exit(0)\"" }],
      }),
      "utf8",
    );

    const loaded = loadDeclarativeHooks(repo);
    expect(loaded.PreToolUse).toHaveLength(1);
    expect(loaded.PreToolUse[0]?.sourceScope).toBe("workspace");

    // In default ask mode without active session permission bridge, fails closed cleanly:
    const denied = await runDeclarativeHooks({
      eventType: "PreToolUse",
      sessionId: "s-deny",
      cwd: repo,
      toolName: "bash",
    });
    expect(denied.allowed).toBe(false);
    expect(denied.blockedReason).toContain("denied");

    // When trusted/skipped permission check runs the hook script cleanly:
    const allowed = await runDeclarativeHooks({
      eventType: "PreToolUse",
      sessionId: "s-ok",
      cwd: repo,
      toolName: "bash",
      skipPermissionCheck: true,
    });
    expect(allowed.allowed).toBe(true);
  });
});
