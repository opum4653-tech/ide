/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { minimatch } from "minimatch";
import { getAgentRuntimeConfig } from "../../hostModules/core/agentRuntimeConfig";

export interface ScopedRuleDoc {
  source: string;
  globs: string[];
  body: string;
}

const MAX_RULE_CHARS = 16_000;

function parseRuleFrontmatter(raw: string): { globs: string[]; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(raw);
  if (!m) return { globs: [], body: raw.trim() };
  const fm = m[1] ?? "";
  const body = (m[2] ?? "").trim();
  const globs: string[] = [];
  for (const line of fm.split(/\r?\n/)) {
    const gMatch = /^\s*globs?\s*:\s*(.+)$/.exec(line);
    if (gMatch) {
      const val = gMatch[1]!.trim().replace(/^\[|\]$/g, "");
      for (const item of val.split(",")) {
        const clean = item.trim().replace(/^["']|["']$/g, "");
        if (clean) globs.push(clean);
      }
    }
  }
  return { globs, body };
}

export async function loadWorkspaceRules(baseCwd: string, activeFiles: readonly string[] = []): Promise<ScopedRuleDoc[]> {
  const candidates: string[] = [];
  const includeThirdParty = getAgentRuntimeConfig().includeThirdPartyConfigs;
  const rootFiles = includeThirdParty ? ["AGENTS.md", "CLAUDE.md", ".cursorrules"] : ["AGENTS.md"];
  for (const fileName of rootFiles) {
    const abs = join(baseCwd, fileName);
    if (existsSync(abs)) candidates.push(abs);
  }
  const rulesDir = join(baseCwd, ".ninide", "rules");
  if (existsSync(rulesDir)) {
    const entries = await readdir(rulesDir, { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      if (e.isFile() && /\.(md|mdc|txt)$/i.test(e.name)) {
        candidates.push(join(rulesDir, e.name));
      }
    }
  }

  const normalizedFiles = activeFiles.map((f) => relative(baseCwd, f).replace(/\\/g, "/"));
  const docs: ScopedRuleDoc[] = [];
  let totalChars = 0;

  for (const file of candidates) {
    if (totalChars >= MAX_RULE_CHARS) break;
    const raw = await readFile(file, "utf8").catch(() => "");
    if (!raw.trim()) continue;
    const { globs, body } = parseRuleFrontmatter(raw);
    if (globs.length > 0 && normalizedFiles.length > 0) {
      const matched = normalizedFiles.some((rel) => globs.some((g) => minimatch(rel, g)));
      if (!matched) continue;
    }
    const remaining = MAX_RULE_CHARS - totalChars;
    const clipped = body.length > remaining ? `${body.slice(0, remaining)}\n... [truncated]` : body;
    docs.push({
      source: relative(baseCwd, file).replace(/\\/g, "/"),
      globs,
      body: clipped,
    });
    totalChars += clipped.length;
  }

  return docs;
}
