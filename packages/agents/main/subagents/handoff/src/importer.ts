/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFile } from "node:child_process";
import { existsSync, lstatSync, realpathSync } from "node:fs";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { product } from "@app/product";
import { plansDir, rulesDir as officialUserRulesDir, skillsDir as officialSkillsDir } from "@app/storage";
import { getAgentRuntimeConfig } from "../../../src/core/agentRuntimeConfig";
import { scrubSecretsFromText } from "../../../../tools/src/guard/security/secretScrubber";
import { isWithinRoot } from "../../../../tools/src/fs/workspace/paths";
import { mcpConfigPath, mcpConfigSave } from "../../../../../../src/app/code/electronMain/host/piResources/mcp";
import type { DetectedAgentHandoff } from "./detector";

export interface ExecuteExternalHandoffRequest {
  handoff: DetectedAgentHandoff;
  includeSkills?: boolean;
  includeRules?: boolean;
  includeMcp?: boolean;
  includeHandoffDoc?: boolean;
}

export interface ExecuteExternalHandoffResult {
  ok: boolean;
  source: DetectedAgentHandoff["source"];
  cwd?: string;
  targetSkillsDir: string;
  skillsImported: string[];
  rulesImported: string[];
  mcpImported: string[];
  mcpSkipped: string[];
  handoffFilePath?: string;
  handoffMarkdown: string;
  initialPrompt: string;
}

export interface HandoffImportPathOverrides {
  skillsDir?: string;
  userRulesDir?: string;
  mcpConfigPath?: string;
  plansDir?: string;
}

function sanitizeSlug(name: string): string {
  const cleaned = name
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return cleaned || "imported";
}

function isSafeSourcePath(sourcePath: string): boolean {
  try {
    if (!existsSync(sourcePath)) return false;
    const st = lstatSync(sourcePath);
    if (st.isSymbolicLink()) return false;
    realpathSync(sourcePath);
    return true;
  } catch {
    return false;
  }
}

function scrub(text: string): string {
  const cfg = getAgentRuntimeConfig();
  if (!cfg.secretScrubberEnabled) return text;
  return scrubSecretsFromText(text, cfg.customSecretPatterns).text;
}

function quickGit(args: readonly string[], cwd: string): Promise<string> {
  return new Promise((resolvePromise) => {
    execFile(
      "git",
      [...args],
      { cwd, timeout: 4000, maxBuffer: 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } },
      (err, stdout) => resolvePromise(err ? "" : stdout.trim()),
    );
  });
}

export async function executeExternalHandoff(
  request: ExecuteExternalHandoffRequest,
  overrides: HandoffImportPathOverrides = {},
): Promise<ExecuteExternalHandoffResult> {
  const { handoff } = request;
  const includeSkills = request.includeSkills !== false;
  const includeRules = request.includeRules !== false;
  const includeMcp = request.includeMcp === true;
  const includeHandoffDoc = request.includeHandoffDoc !== false;

  const targetCwd = handoff.cwd?.trim() ? resolve(handoff.cwd.trim()) : undefined;
  const targetSkillsDir = resolve(overrides.skillsDir ?? officialSkillsDir());
  const targetRulesDir = targetCwd
    ? join(targetCwd, product.dataFolderName, "rules")
    : resolve(overrides.userRulesDir ?? officialUserRulesDir());
  const targetMcpFile = resolve(overrides.mcpConfigPath ?? (await mcpConfigPath()));
  const targetHandoffDir = targetCwd
    ? join(targetCwd, product.dataFolderName, "handoff")
    : resolve(overrides.plansDir ?? plansDir());

  const skillsImported: string[] = [];
  if (includeSkills && handoff.skills.length > 0) {
    await mkdir(targetSkillsDir, { recursive: true });
    for (const skill of handoff.skills) {
      if (!isSafeSourcePath(skill.sourcePath)) continue;
      const safeFolder = sanitizeSlug(skill.name);
      const destDir = join(targetSkillsDir, safeFolder);
      if (!isWithinRoot(targetSkillsDir, destDir)) continue;
      if (resolve(skill.sourcePath) === resolve(destDir)) {
        skillsImported.push(safeFolder);
        continue;
      }
      try {
        if (skill.kind === "directory") {
          await cp(skill.sourcePath, destDir, {
            recursive: true,
            force: true,
            filter: (src) => {
              const base = src.split(/[\\/]/).pop() ?? "";
              return base !== "node_modules" && base !== ".git";
            },
          });
          skillsImported.push(safeFolder);
        } else {
          const rawMd = await readFile(skill.sourcePath, "utf8");
          await mkdir(destDir, { recursive: true });
          await writeFile(join(destDir, "SKILL.md"), scrub(rawMd), "utf8");
          skillsImported.push(safeFolder);
        }
      } catch {
        // Continue importing remaining valid skills
      }
    }
  }

  const rulesImported: string[] = [];
  if (includeRules && handoff.rules.length > 0) {
    await mkdir(targetRulesDir, { recursive: true });
    for (const rule of handoff.rules) {
      if (!isSafeSourcePath(rule.sourcePath)) continue;
      try {
        const content = scrub(await readFile(rule.sourcePath, "utf8"));
        if (!content.trim()) continue;
        const safeFile = `${handoff.source}-${sanitizeSlug(rule.name.replace(/\.(md|mdc|txt)$/i, ""))}.md`;
        const destFile = join(targetRulesDir, safeFile);
        if (!isWithinRoot(targetRulesDir, destFile)) continue;
        await writeFile(destFile, content, "utf8");
        rulesImported.push(safeFile);
      } catch {
        // Skip unreadable rule
      }
    }
  }

  const mcpImported: string[] = [];
  const mcpSkipped: string[] = [];
  if (includeMcp && handoff.mcpServers.length > 0) {
    let existingConfig: { mcpServers?: Record<string, Record<string, unknown>> } & Record<string, unknown> = {
      mcpServers: {},
    };
    try {
      existingConfig = JSON.parse(await readFile(targetMcpFile, "utf8")) as typeof existingConfig;
    } catch {
      existingConfig = { mcpServers: {} };
    }
    const nextServers: Record<string, Record<string, unknown>> = {
      ...(existingConfig.mcpServers ?? {}),
    };
    for (const server of handoff.mcpServers) {
      if (Object.prototype.hasOwnProperty.call(nextServers, server.name)) {
        mcpSkipped.push(server.name);
        continue;
      }
      // Strip raw secret-like env literals during cross-tool import; keep ${VAR} references intact.
      const cloned = { ...server.config };
      if (cloned.env && typeof cloned.env === "object") {
        const safeEnv: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(cloned.env as Record<string, unknown>)) {
          if (typeof v === "string") {
            const scrubbed = scrub(v);
            safeEnv[k] = scrubbed === v && server.hasSecretEnv && /(?:key|token|secret|password|auth)/i.test(k)
              ? `\${${k}}`
              : scrubbed;
          } else {
            safeEnv[k] = v;
          }
        }
        cloned.env = safeEnv;
      }
      nextServers[server.name] = cloned;
      mcpImported.push(server.name);
    }
    if (mcpImported.length > 0) {
      const payloadText = JSON.stringify({ ...existingConfig, mcpServers: nextServers }, null, 2);
      if (!overrides.mcpConfigPath) {
        await mcpConfigSave(payloadText, targetCwd);
      } else {
        await mkdir(dirname(targetMcpFile), { recursive: true });
        await writeFile(targetMcpFile, payloadText, "utf8");
      }
    }
  }

  let gitStatus = "";
  let gitDiffStat = "";
  if (targetCwd && existsSync(targetCwd)) {
    [gitStatus, gitDiffStat] = await Promise.all([
      quickGit(["status", "--short"], targetCwd),
      quickGit(["diff", "--stat"], targetCwd),
    ]);
  }

  const ss = handoff.sessionSummary;
  const docLines: string[] = [
    `# External Agent Handoff (${handoff.label})`,
    "",
    `- **Source Agent:** ${handoff.label} (\`${handoff.source}\`)`,
    targetCwd ? `- **Workspace:** \`${targetCwd}\`` : "",
    skillsImported.length > 0
      ? `- **Imported Skills (\`${targetSkillsDir}\`):** ${skillsImported.map((s) => `\`${s}\``).join(", ")}`
      : "",
    rulesImported.length > 0
      ? `- **Imported Rules (\`${targetRulesDir}\`):** ${rulesImported.map((r) => `\`${r}\``).join(", ")}`
      : "",
    mcpImported.length > 0 ? `- **Imported MCP Servers:** ${mcpImported.map((m) => `\`${m}\``).join(", ")}` : "",
    "",
    "## Previous Session Context",
    ss?.goalOrLastUser ? `### Last User Objective\n${scrub(ss.goalOrLastUser)}\n` : "",
    ss?.lastAssistantSummary ? `### Last Agent Progress / Stopped At\n${scrub(ss.lastAssistantSummary)}\n` : "",
    ss?.editedFiles && ss.editedFiles.length > 0
      ? `### Files Touched Previously\n${ss.editedFiles.map((f) => `- \`${f}\``).join("\n")}\n`
      : "",
    gitStatus || gitDiffStat
      ? [
          "## Live Workspace Ground Truth (Current Git State)",
          gitStatus ? `\`\`\`\n${gitStatus.split("\n").slice(0, 30).join("\n")}\n\`\`\`` : "",
          gitDiffStat ? `\`\`\`\n${gitDiffStat.split("\n").slice(0, 20).join("\n")}\n\`\`\`` : "",
        ]
          .filter(Boolean)
          .join("\n\n")
      : "",
  ].filter(Boolean);

  const handoffMarkdown = docLines.join("\n");
  let handoffFilePath: string | undefined;
  if (includeHandoffDoc) {
    await mkdir(targetHandoffDir, { recursive: true });
    handoffFilePath = join(targetHandoffDir, `${handoff.source}Handoff.md`);
    if (isWithinRoot(targetHandoffDir, handoffFilePath)) {
      await writeFile(handoffFilePath, handoffMarkdown, "utf8");
    }
  }

  const promptParts = [
    `Continue the unfinished work handed off from ${handoff.label}.`,
    handoffFilePath ? `Read the handoff document at \`${handoffFilePath}\` first.` : "",
    skillsImported.length > 0
      ? `Imported skills are now installed in \`${targetSkillsDir}\`: ${skillsImported.join(", ")}.`
      : "",
    ss?.goalOrLastUser ? `Previous request: ${scrub(ss.goalOrLastUser).slice(0, 320)}` : "",
    "Inspect current workspace files and git state to verify where work stands before making changes, then continue cleanly.",
  ].filter(Boolean);

  return {
    ok: true,
    source: handoff.source,
    ...(targetCwd ? { cwd: targetCwd } : {}),
    targetSkillsDir,
    skillsImported,
    rulesImported,
    mcpImported,
    mcpSkipped,
    ...(handoffFilePath ? { handoffFilePath } : {}),
    handoffMarkdown,
    initialPrompt: promptParts.join(" "),
  };
}
