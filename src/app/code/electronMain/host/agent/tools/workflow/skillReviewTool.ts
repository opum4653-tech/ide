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
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { resolveToolPath } from "../fs/paths";
import { registerGuardedTool } from "../toolSafety";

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
  const fmMatch = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const hasFrontmatter = Boolean(fmMatch);
  const nameMatch = fmMatch?.[1]?.match(/^name:\s*(.+)$/m);
  const descMatch = fmMatch?.[1]?.match(/^description:\s*(.+)$/m);
  const findings: string[] = [];

  if (!hasFrontmatter) findings.push("Missing YAML frontmatter (--- ... ---)");
  if (!nameMatch?.[1]?.trim()) findings.push("Missing frontmatter 'name' field");
  if (!descMatch?.[1]?.trim()) findings.push("Missing frontmatter 'description' field");

  for (const pat of RISKY_SKILL_PATTERNS) {
    if (pat.re.test(content)) {
      findings.push(`Potential risk pattern detected: ${pat.label}`);
    }
  }

  return {
    hasFrontmatter,
    ...(nameMatch?.[1] ? { name: nameMatch[1].trim() } : {}),
    ...(descMatch?.[1] ? { description: descMatch[1].trim() } : {}),
    charCount: content.length,
    estimatedTokens: Math.ceil(content.length / 4),
    findings,
  };
}

export function registerSkillReviewTool(pi: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(pi, {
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
    execute: async (_id, params) => {
      const target = String(params.target ?? "").trim();
      if (target === "inline://SKILL.md" || typeof params.inlineContent === "string") {
        const raw = String(params.inlineContent ?? "");
        const report = analyzeSkillMarkdownStatic(raw);
        return {
          content: [{ type: "text", text: JSON.stringify({ untrustedReviewData: true, target, ...report }) }],
          details: { ok: true, findingsCount: report.findings.length },
        };
      }

      const abs = resolveToolPath(baseCwd, target);
      if (!existsSync(abs)) {
        return {
          content: [{ type: "text", text: JSON.stringify({ error: `Target not found: ${target}` }) }],
          details: { ok: false },
        };
      }

      const st = await stat(abs);
      const skillFile = st.isDirectory() ? join(abs, "SKILL.md") : abs;
      if (!existsSync(skillFile)) {
        return {
          content: [{ type: "text", text: JSON.stringify({ error: "SKILL.md not found in target directory" }) }],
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
              target: relative(baseCwd, abs).replace(/\\/g, "/"),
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
