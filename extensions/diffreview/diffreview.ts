/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface DiffDefectFinding {
  severity: "high" | "medium" | "low";
  file: string;
  line: number;
  title: string;
  evidence: string;
}

const DIFF_RULES: ReadonlyArray<{
  severity: DiffDefectFinding["severity"];
  title: string;
  test: (line: string, file: string) => boolean;
}> = [
  {
    severity: "high",
    title: "Unsafe raw HTML / eval sink introduced",
    test: (line) => /\bdangerouslySetInnerHTML\b|\beval\s*\(|\bnew\s+Function\s*\(/u.test(line),
  },
  {
    severity: "high",
    title: "Empty catch block swallows failure silently",
    test: (line) => /catch\s*(?:\([^)]*\))?\s*\{\s*\}/u.test(line),
  },
  {
    severity: "medium",
    title: "Raw native <select> control violates @app/primitives rule",
    test: (line, file) => /\.(tsx|jsx)$/i.test(file) && /<select(?:\s|>)/i.test(line),
  },
  {
    severity: "medium",
    title: "Hardcoded hex color outside globals.css token sheet",
    test: (line, file) =>
      !/globals\.css$/i.test(file) &&
      /\.(css|tsx|jsx)$/i.test(file) &&
      /#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/.test(line) &&
      !/var\(--/u.test(line),
  },
  {
    severity: "low",
    title: "Unbounded console.log left in added diff",
    test: (line, file) => /\.(ts|tsx|js|jsx)$/i.test(file) && /\bconsole\.log\s*\(/.test(line),
  },
];

export function analyzeUnifiedDiffForDefects(diffText: string): DiffDefectFinding[] {
  const findings: DiffDefectFinding[] = [];
  let currentFile = "";
  let newLine = 0;

  for (const raw of diffText.split(/\r?\n/u)) {
    if (raw.startsWith("+++ b/")) {
      currentFile = raw.slice(6).trim();
      continue;
    }
    const hunk = /^@@\s+-\d+(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@/.exec(raw);
    if (hunk?.[1]) {
      newLine = Number(hunk[1]);
      continue;
    }
    if (!raw.startsWith("+") || raw.startsWith("+++")) continue;
    const added = raw.slice(1);
    for (const rule of DIFF_RULES) {
      if (rule.test(added, currentFile)) {
        findings.push({
          severity: rule.severity,
          file: currentFile || "unknown",
          line: newLine || 1,
          title: rule.title,
          evidence: added.trim().slice(0, 120),
        });
      }
    }
    newLine += 1;
  }

  return findings;
}

export function formatDiffReviewMarkdown(findings: readonly DiffDefectFinding[]): string {
  if (findings.length === 0) {
    return "No automated diff-rule defects detected across added lines.";
  }
  return findings
    .map(
      (f) =>
        `- **[${f.severity.toUpperCase()}]** [${f.file}#L${f.line}](${f.file}#L${f.line}) — ${f.title}: \`${f.evidence}\``,
    )
    .join("\n");
}

export default function createDiffReviewExtension(api?: ExtensionAPI): ExtensionFactory | void {
  const register = (ninsorAgent: ExtensionAPI): void => {
    const toolApi = ninsorAgent as unknown as {
      registerTool?: (def: Record<string, unknown>) => void;
    };
    if (typeof toolApi.registerTool !== "function") return;

    toolApi.registerTool({
      name: "diffReview",
      label: "Run Bugbot-style local diff defect scan",
      description:
        "Inspect current working-tree or staged git unified diff for structural bugs, empty catch blocks, unsafe sinks, raw <select>, and hardcoded colors.",
      parameters: {
        type: "object",
        properties: {
          staged: { type: "boolean", description: "Inspect staged changes instead of unstaged working tree" },
        },
      },
      execute: async (_id: string, params: Record<string, unknown>, _s: unknown, _u: unknown, ctx?: { cwd?: string }) => {
        const base = ctx?.cwd || process.cwd();
        const args = params.staged ? ["diff", "--staged", "-U3"] : ["diff", "-U3"];
        const { stdout } = await execFileAsync("git", args, {
          cwd: base,
          timeout: 15_000,
          maxBuffer: 4 * 1024 * 1024,
          windowsHide: true,
        }).catch(() => ({ stdout: "" }));
        const findings = analyzeUnifiedDiffForDefects(stdout);
        return {
          content: [{ type: "text", text: formatDiffReviewMarkdown(findings) }],
          details: { ok: true, findingCount: findings.length, findings },
        };
      },
    });
  };

  if (api && typeof (api as unknown as { registerTool?: unknown }).registerTool === "function") {
    register(api);
    return;
  }
  return register;
}
