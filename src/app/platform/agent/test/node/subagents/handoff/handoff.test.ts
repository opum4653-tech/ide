/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { detectExternalAgentHandoffs } from "../../../../node/subagents/handoff/detector";
import { executeExternalHandoff } from "../../../../node/subagents/handoff/importer";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("External Agent Handoff Detector & Importer", () => {
  it("detects Claude Code, Cursor, Antigravity, and Codex skills/rules/sessions and imports skills directly into targetSkillsDir", async () => {
    const root = mkdtempSync(join(tmpdir(), "handoff-e2e-"));
    tempDirs.push(root);

    const home = join(root, "home");
    const appData = join(root, "appdata");
    const repo = join(root, "repo", "website");
    const officialSkillsTarget = join(root, "ninsor", "skills");
    const officialUserRules = join(root, "ninsor", "rules");
    const officialMcp = join(root, "ninsor", "runtime", "mcp.json");
    const officialPlans = join(root, "ninsor", "plans");

    mkdirSync(repo, { recursive: true });
    mkdirSync(join(home, ".claude", "skills", "laravelAudit"), { recursive: true });
    writeFileSync(
      join(home, ".claude", "skills", "laravelAudit", "SKILL.md"),
      "---\ndescription: Audit Laravel routes and controllers\n---\nCheck routes and CSRF middleware.\n",
      "utf8",
    );
    writeFileSync(join(repo, "CLAUDE.md"), "Always run phpunit before finishing.", "utf8");
    writeFileSync(
      join(home, ".claude.json"),
      JSON.stringify({
        mcpServers: {
          github: {
            command: "npx",
            args: ["-y", "@modelcontextprotocol/server-github"],
            env: { GITHUB_PERSONAL_ACCESS_TOKEN: "ghp_1234567890abcdef1234567890abcdef1234" },
          },
        },
      }),
      "utf8",
    );
    mkdirSync(join(home, ".claude", "projects", "website"), { recursive: true });
    writeFileSync(
      join(home, ".claude", "projects", "website", "sess-1.jsonl"),
      [
        JSON.stringify({
          type: "user",
          sessionId: "claude-sess-1",
          cwd: repo,
          message: { role: "user", content: "Fix checkout validation with key sk-live-secret1234567890abcdef" },
        }),
        JSON.stringify({
          type: "assistant",
          message: {
            role: "assistant",
            content: [
              { type: "text", text: "Updated CheckoutController. Stopped before adding regression test." },
              { type: "tool_use", name: "edit_file", input: { file_path: join(repo, "app/CheckoutController.php") } },
            ],
          },
        }),
      ].join("\n"),
      "utf8",
    );

    mkdirSync(join(home, ".gemini", "antigravity", "skills", "seoCheck"), { recursive: true });
    writeFileSync(
      join(home, ".gemini", "antigravity", "skills", "seoCheck", "SKILL.md"),
      "---\ndescription: SEO canonical checker\n---\nVerify canonical meta tags.\n",
      "utf8",
    );
    mkdirSync(join(home, ".gemini", "antigravity", "brain", "conv-99"), { recursive: true });
    writeFileSync(join(home, ".gemini", "antigravity", "brain", "conv-99", "task.md"), "- [x] Inspect headers\n- [ ] Add tests\n", "utf8");

    mkdirSync(join(repo, ".cursor", "rules"), { recursive: true });
    writeFileSync(join(repo, ".cursor", "rules", "blade.mdc"), "Prefer components over inline script.", "utf8");

    const detected = await detectExternalAgentHandoffs({ cwd: repo, homeDir: home, appDataDir: appData });
    const sources = detected.map((d) => d.source);
    expect(sources).toContain("claude");
    expect(sources).toContain("antigravity");
    expect(sources).toContain("cursor");

    const claude = detected.find((d) => d.source === "claude")!;
    expect(claude.skills.map((s) => s.name)).toContain("laravelAudit");
    expect(claude.mcpServers[0]?.hasSecretEnv).toBe(true);
    expect(claude.sessionSummary?.editedFiles[0]).toContain("CheckoutController.php");

    const result = await executeExternalHandoff(
      {
        handoff: claude,
        includeSkills: true,
        includeRules: true,
        includeMcp: true,
        includeHandoffDoc: true,
      },
      {
        skillsDir: officialSkillsTarget,
        userRulesDir: officialUserRules,
        mcpConfigPath: officialMcp,
        plansDir: officialPlans,
      },
    );

    expect(result.ok).toBe(true);
    expect(result.skillsImported).toContain("laravelAudit");
    expect(existsSync(join(officialSkillsTarget, "laravelAudit", "SKILL.md"))).toBe(true);
    expect(result.rulesImported.length).toBeGreaterThan(0);
    expect(result.mcpImported).toContain("github");

    const writtenMcp = readFileSync(officialMcp, "utf8");
    expect(writtenMcp).not.toContain("ghp_1234567890abcdef1234567890abcdef1234");

    expect(result.handoffFilePath).toBeTruthy();
    const doc = readFileSync(result.handoffFilePath!, "utf8");
    expect(doc).toContain("CheckoutController.php");
    expect(doc).not.toContain("sk-live-secret1234567890abcdef");
    expect(result.initialPrompt).toContain("laravelAudit");
    expect(result.initialPrompt).toContain(result.handoffFilePath!);
  });
});
