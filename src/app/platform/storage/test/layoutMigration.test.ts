/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  aiTrackingDir,
  dataRoot,
  ensureDataLayoutSync,
  getAiTrackingStore,
  isProtectedDataPath,
  plansDir,
  projectDir,
  resetAiTrackingStoreForTests,
  skillsDir,
  vaultDir,
} from "../node/index";

describe("storage data layout & security guard", () => {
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

  it("creates Cursor-aligned folders, migrates legacy agent/ to runtime/, and removes duplicate agent/", () => {
    tempRoot = mkdtempSync(join(tmpdir(), "ninsor-layout-"));
    const root = join(tempRoot, ".ninsor");
    const legacyAgent = join(root, "agent");
    const runtime = join(root, "runtime");
    process.env.APP_AGENT_DIR = runtime;

    // Seed legacy agent/ files before migration
    ensureDataLayoutSync();
    rmSync(join(root, ".layout-version"), { force: true });
    rmSync(join(aiTrackingDir(), "editToolStats.json"), { force: true });
    rmSync(join(vaultDir(), "app-harness-token"), { force: true });
    mkdirSync(legacyAgent, { recursive: true });
    writeFileSync(join(root, "editToolStats.json"), '{"gpt":{"edit":{"success":1,"failure":0}}}', "utf8");
    writeFileSync(join(legacyAgent, "app-harness-token"), "legacy-token-12345678901234567890", "utf8");
    writeFileSync(join(legacyAgent, "settings.json"), '{"theme":"dark"}', "utf8");

    ensureDataLayoutSync();

    expect(dataRoot()).toBe(root);
    expect(existsSync(join(root, ".gitignore"))).toBe(true);
    expect(readFileSync(join(root, ".gitignore"), "utf8")).toContain("!projects/*/agent-transcripts/");
    expect(existsSync(join(root, "argv.json"))).toBe(true);
    expect(existsSync(plansDir())).toBe(true);
    expect(existsSync(join(aiTrackingDir(), "editToolStats.json"))).toBe(true);
    expect(existsSync(join(root, "editToolStats.json"))).toBe(false);
    expect(existsSync(join(vaultDir(), "app-harness-token"))).toBe(true);
    expect(existsSync(join(runtime, "settings.json"))).toBe(true);
    expect(existsSync(legacyAgent)).toBe(false);
    expect(projectDir("/tmp/demo", "agent-transcripts")).toContain("projects");
  });

  it("identifies protected vault, token, key, and sqlite paths", () => {
    tempRoot = mkdtempSync(join(tmpdir(), "ninsor-guard-"));
    process.env.APP_AGENT_DIR = join(tempRoot, ".ninsor", "agent");

    expect(isProtectedDataPath(join(vaultDir(), "app-harness-token"))).toBe(true);
    expect(isProtectedDataPath(join(dataRoot(), "agent", "auth.json"))).toBe(true);
    expect(isProtectedDataPath(join(dataRoot(), "agent", "app.sqlite"))).toBe(true);
    expect(isProtectedDataPath(join(plansDir(), "my.plan.md"))).toBe(false);
    expect(isProtectedDataPath(join(tempRoot, "workspace", "README.md"))).toBe(false);
  });

  it("syncs default skills with .sync-manifest.json and records AI tracking telemetry in SQLite", () => {
    tempRoot = mkdtempSync(join(tmpdir(), "ninsor-ai-track-"));
    process.env.APP_AGENT_DIR = join(tempRoot, ".ninsor", "runtime");

    ensureDataLayoutSync();

    expect(existsSync(join(skillsDir(), ".sync-manifest.json"))).toBe(true);
    expect(existsSync(join(skillsDir(), "autopilot", "SKILL.md"))).toBe(true);
    expect(existsSync(join(skillsDir(), "review-security", "SKILL.md"))).toBe(true);

    const store = getAiTrackingStore();
    store.recordCodeHash({ hash: "abc123", source: "agent", fileExtension: ".ts", model: "deepseek" });
    store.recordEditOutcome("deepseek", "edit", true);
    store.recordVerificationRun({ kind: "typecheck", passed: true, durationMs: 1200 });
    store.upsertConversationSummary({ conversationId: "c1", title: "Demo", tldr: "Built feature" });

    const stats = store.getSummaryStats();
    expect(stats.codeHashes).toBe(1);
    expect(stats.conversationSummaries).toBe(1);
    expect(stats.verificationRuns).toBe(1);
    expect(stats.editOutcomes[0]).toMatchObject({ modelFamily: "deepseek", toolName: "edit", successCount: 1 });
  });
});
