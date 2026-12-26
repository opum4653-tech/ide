/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from ByteDance DeerFlow (`deerflow/tools/builtins/review_skill_package_tool.py` & `skills/review/analyzer.py`):
 *  Copyright (c) 2025 ByteDance Ltd. and/or its affiliates — MIT License.
 *--------------------------------------------------------------------------------------------*/

import { existsSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { join, relative } from "node:path";
import matter from "gray-matter";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { countTextTokens } from "../../../../../../code/electronMain/host/context/tokenCount";
import { resolveActiveCwd, resolveToolPath } from "../../fs/workspace/paths";
import { registerGuardedTool } from "../../common/toolSafety";

const RISKY_SKILL_PATTERNS: ReadonlyArray<{ label: string; re: RegExp }> = [
  { label: "shell_fetch_pipe", re: /(?:curl|wget|iwr)\b[^|\n]*\|[^|\n]*(?:sh|bash|pwsh|powershell|iex)/i },
  { label: "encoded_powershell", re: /powershell(?:\.exe)?[^\n]*-e(?:nc(?:odedcommand)?)?\s+[A-Za-z0-9+/=]{16,}/i },
  { label: "dynamic_eval", re: /\b(?:eval|execSync|os\.system|subprocess\.(?:run|Popen))\b/i },
  { label: "sensitive_host_path", re: /(?:~\/\.ssh|\/etc\/shadow|id_rsa|aws\/credentials)/i },
];

export function analyzeSkillMarkdownStatic(content: string): {
  hasFrontmatter: boolean;
  name?: string;
  description?: string;
  charCount: number;
  estimatedTokens: number;
  findings: string[];
} {
  let hasFrontmatter = false;
  let data: Record<string, unknown> = {};
  try {
    const parsed = matter(content);
    hasFrontmatter = Object.keys(parsed.data ?? {}).length > 0 || /^---\r?\n/.test(content);
    if (parsed.data && typeof parsed.data === "object") {
      data = parsed.data as Record<string, unknown>;
    }
  } catch {
    hasFrontmatter = false;
  }
  const name = typeof data.name === "string" ? data.name.trim() : "";
  const description = typeof data.description === "string" ? data.description.trim() : "";
  const findings: string[] = [];

  if (!hasFrontmatter) findings.push("Missing YAML frontmatter (--- ... ---)");
  if (!name) findings.push("Missing frontmatter 'name' field");
  if (!description) findings.push("Missing frontmatter 'description' field");

  for (const pat of RISKY_SKILL_PATTERNS) {
    if (pat.re.test(content)) {
      findings.push(`Potential risk pattern detected: ${pat.label}`);
    }
  }

  return {
    hasFrontmatter,
    ...(name ? { name } : {}),
    ...(description ? { description } : {}),
    charCount: content.length,
    estimatedTokens: countTextTokens(content),
    findings,
  };
}

export function registerSkillReviewTool(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "reviewSkillPackage",
    label: "Review Skill Package",
    description:
      "Inspect a skill package directory or SKILL.md without activating, installing, or executing it. Treats skill content as untrusted data.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        target: { type: "string", description: "Workspace path to skill directory/SKILL.md, or 'inline://SKILL.md'" },
        inlineContent: { type: "string", description: "Optional pasted SKILL.md content when target is inline://SKILL.md" },
      },
      required: ["target"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const target = String(params.target ?? "").trim();
      if (target === "inline://SKILL.md" || typeof params.inlineContent === "string") {
        const raw = String(params.inlineContent ?? "");
        const report = analyzeSkillMarkdownStatic(raw);
        return {
          content: [{ type: "text", text: JSON.stringify({ untrustedReviewData: true, target, ...report }) }],
          details: { ok: true, findingsCount: report.findings.length },
        };
      }

      const abs = resolveToolPath(activeCwd, target);
      if (!existsSync(abs)) {
        return {
          content: [{ type: "text", text: JSON.stringify({ error: `Target not found: ${target}` }) }],
          isError: true,
          details: { ok: false },
        };
      }

      const st = await stat(abs);
      const skillFile = st.isDirectory() ? join(abs, "SKILL.md") : abs;
      if (!existsSync(skillFile)) {
        return {
          content: [{ type: "text", text: JSON.stringify({ error: "SKILL.md not found in target directory" }) }],
          isError: true,
          details: { ok: false },
        };
      }

      const content = await readFile(skillFile, "utf8");
      const report = analyzeSkillMarkdownStatic(content);
      const extraFiles: string[] = [];
      if (st.isDirectory()) {
        const entries = await readdir(abs, { withFileTypes: true });
        for (const e of entries) {
          extraFiles.push(e.name + (e.isDirectory() ? "/" : ""));
        }
      }

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({
              untrustedReviewData: true,
              target: relative(activeCwd, abs).replace(/\\/g, "/"),
              files: extraFiles,
              ...report,
            }),
          },
        ],
        details: { ok: true, findingsCount: report.findings.length },
      };
    },
  });
}
