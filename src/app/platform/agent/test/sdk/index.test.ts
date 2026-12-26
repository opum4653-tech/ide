/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ensureDataLayoutSync, resetAiTrackingStoreForTests, vaultDir } from "@app/storage";
import {
  AgentSdkClient,
  getTrackingStats,
  readHarnessTokenFromVault,
  writeUserRule,
  writeUserSkill,
  writeUserSubagent,
} from "../../node/sdk/index";

describe("@app/sdk", () => {
  const prevEnv = process.env.APP_AGENT_DIR;
  let tempRoot: string | null = null;

  afterEach(() => {
    resetAiTrackingStoreForTests();
    if (prevEnv === undefined) delete process.env.APP_AGENT_DIR;
    else process.env.APP_AGENT_DIR = prevEnv;
    if (tempRoot) {
      rmSync(tempRoot, { recursive: true, force: true });
      tempRoot = null;
    }
  });

  it("reads vault token, writes user rule/skill/subagent, and queries AI tracking stats", () => {
    tempRoot = mkdtempSync(join(tmpdir(), "ninsor-sdk-"));
    process.env.APP_AGENT_DIR = join(tempRoot, ".ninsor", "runtime");
    ensureDataLayoutSync();

    writeFileSync(join(vaultDir(), "app-harness-token"), "sdk-test-token-1234567890", "utf8");
    expect(readHarnessTokenFromVault()).toBe("sdk-test-token-1234567890");

    const client = AgentSdkClient.connect({ baseUrl: "http://127.0.0.1:52816" });
    expect(client).toBeTruthy();

    const rulePath = writeUserRule("strict-tokens", "Use --wb-* tokens only.");
    const skillPath = writeUserSkill("custom-audit", "Audit custom modules", "# Audit\nCheck invariants.");
    const agentPath = writeUserSubagent("qa-bot", "Runs QA checks", "Verify all outputs.");

    expect(existsSync(rulePath)).toBe(true);
    expect(readFileSync(skillPath, "utf8")).toContain("name: custom-audit");
    expect(readFileSync(agentPath, "utf8")).toContain("name: qa-bot");

    const stats = getTrackingStats();
    expect(stats.codeHashes).toBe(0);
  });
});
