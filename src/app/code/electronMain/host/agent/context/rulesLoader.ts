/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { minimatch } from "minimatch";
import { parseFrontmatter, stripFrontmatter } from "@earendil-works/pi-coding-agent";
import { product } from "@app/product";
import { rulesDir as getGlobalRulesDir } from "@app/storage";
import { getAgentRuntimeConfig } from "../mainAgent/core/agentRuntimeConfig";

export interface ScopedRuleDoc {
  source: string;
  globs: string[];
  keywords?: string[];
  body: string;
}

const MAX_RULE_CHARS = 16_000;

function normalizeGlobTokens(rawValue: string): string[] {
  return rawValue
    .trim()
    .replace(/^\[|\]$/g, "")
    .split(",")
    .map((item) => item.trim().replace(/^["']|["']$/g, ""))
    .filter(Boolean);
}

function normalizeGlobsField(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((item) => String(item ?? "").trim().replace(/^["']|["']$/g, ""))
      .filter(Boolean);
  }
  if (typeof value === "string") {
    return normalizeGlobTokens(value);
  }
  return [];
}

function parseRuleFrontmatter(raw: string): { globs: string[]; keywords: string[]; body: string } {
  try {
    const parsed = parseFrontmatter<{
      globs?: unknown;
      glob?: unknown;
      paths?: unknown;
      triggers?: unknown;
      keywords?: unknown;
    }>(raw);
    const globs = normalizeGlobsField(parsed.frontmatter.globs ?? parsed.frontmatter.glob ?? parsed.frontmatter.paths);
    const keywords = normalizeGlobsField(parsed.frontmatter.keywords ?? parsed.frontmatter.triggers);
    return { globs, keywords, body: parsed.body.trim() };
  } catch {
    const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n([\s\S]*))?$/.exec(raw);
    if (!fmMatch) {
      return { globs: [], keywords: [], body: stripFrontmatter(raw).trim() || raw.trim() };
    }
    const globs: string[] = [];
    const keywords: string[] = [];
    for (const line of (fmMatch[1] ?? "").split(/\r?\n/)) {
      const gMatch = /^\s*(?:globs?|paths?)\s*:\s*(.+)$/.exec(line);
      if (gMatch) {
        globs.push(...normalizeGlobTokens(gMatch[1]!));
      }
      const kMatch = /^\s*(?:keywords?|triggers?)\s*:\s*(.+)$/.exec(line);
      if (kMatch) {
        keywords.push(...normalizeGlobTokens(kMatch[1]!));
      }
    }
    return { globs, keywords, body: stripFrontmatter(raw).trim() };
  }
}

function isPathInsideBase(baseCwd: string, candidatePath: string): boolean {
  const normBase = resolve(baseCwd);
  const normCand = isAbsolute(candidatePath) ? resolve(candidatePath) : resolve(normBase, candidatePath);
  const rel = relative(normBase, normCand);
  if (!rel) return true;
  if (rel === ".." || rel.startsWith(`..${sep}`) || rel.startsWith("../") || rel.startsWith("..\\")) {
    return false;
  }
  return !isAbsolute(rel);
}

function collectNestedRuleDirs(baseCwd: string, activeFiles: readonly string[]): string[] {
  const normBase = resolve(baseCwd);
  const dirSet = new Set<string>();
  for (const file of activeFiles) {
    const trimmed = file.trim();
    if (!trimmed || !isPathInsideBase(normBase, trimmed)) continue;
    const absFile = isAbsolute(trimmed) ? resolve(trimmed) : resolve(normBase, trimmed);
    const chain: string[] = [];
    let cur = dirname(absFile);
    while (cur !== normBase && isPathInsideBase(normBase, cur)) {
      chain.unshift(cur);
      const parent = dirname(cur);
      if (parent === cur) break;
      cur = parent;
    }
    for (const dir of chain) dirSet.add(dir);
  }
  return [...dirSet];
}

async function appendRulesFromDirectory(
  dir: string,
  includeThirdParty: boolean,
  seenFiles: Set<string>,
  candidates: string[],
): Promise<void> {
  const directFiles = includeThirdParty
    ? ["AGENTS.md", "CLAUDE.md", ".cursorrules", ".github/copilot-instructions.md"]
    : ["AGENTS.md"];
  for (const fileName of directFiles) {
    const abs = resolve(join(dir, fileName));
    if (existsSync(abs) && !seenFiles.has(abs)) {
      seenFiles.add(abs);
      candidates.push(abs);
    }
  }
  const rulesDir = join(dir, product.dataFolderName, "rules");
  if (existsSync(rulesDir)) {
    const entries = await readdir(rulesDir, { withFileTypes: true }).catch(() => []);
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const e of entries) {
      if (e.isFile() && /\.(md|mdc|txt)$/i.test(e.name)) {
        const abs = resolve(join(rulesDir, e.name));
        if (!seenFiles.has(abs)) {
          seenFiles.add(abs);
          candidates.push(abs);
        }
      }
    }
  }
}

export async function loadWorkspaceRules(
  baseCwd: string,
  activeFiles: readonly string[] = [],
  promptText?: string,
): Promise<ScopedRuleDoc[]> {
  const candidates: string[] = [];
  const seenFiles = new Set<string>();
  const includeThirdParty = getAgentRuntimeConfig().includeThirdPartyConfigs;

  await appendRulesFromDirectory(resolve(baseCwd), includeThirdParty, seenFiles, candidates);
  for (const nestedDir of collectNestedRuleDirs(baseCwd, activeFiles)) {
    await appendRulesFromDirectory(nestedDir, includeThirdParty, seenFiles, candidates);
  }
  const globalRules = getGlobalRulesDir();
  const { listMarketplaceRuleDirs } = await import("../../piResources/marketplacePlugins");
  const pluginRuleDirs = await listMarketplaceRuleDirs(baseCwd).catch(() => []);
  for (const ruleRoot of [globalRules, ...pluginRuleDirs]) {
    if (existsSync(ruleRoot)) {
      const entries = await readdir(ruleRoot, { withFileTypes: true }).catch(() => []);
      entries.sort((a, b) => a.name.localeCompare(b.name));
      for (const e of entries) {
        if (e.isFile() && /\.(md|mdc|txt)$/i.test(e.name)) {
          const abs = resolve(join(ruleRoot, e.name));
          if (!seenFiles.has(abs)) {
            seenFiles.add(abs);
            candidates.push(abs);
          }
        }
      }
    }
  }

  const normalizedFiles = activeFiles
    .filter((f) => f.trim() && isPathInsideBase(baseCwd, f))
    .map((f) => relative(resolve(baseCwd), isAbsolute(f) ? resolve(f) : resolve(baseCwd, f)).replace(/\\/g, "/"));
  const docs: ScopedRuleDoc[] = [];
  let totalChars = 0;

  const lowerPrompt = typeof promptText === "string" ? promptText.toLowerCase() : "";
  for (const file of candidates) {
    if (totalChars >= MAX_RULE_CHARS) break;
    const raw = await readFile(file, "utf8").catch(() => "");
    if (!raw.trim()) continue;
    const { globs, keywords, body } = parseRuleFrontmatter(raw);
    if (keywords.length > 0) {
      const keywordMatched =
        lowerPrompt.length > 0 && keywords.some((kw) => lowerPrompt.includes(kw.toLowerCase()));
      if (!keywordMatched) continue;
    }
    if (globs.length > 0) {
      const matched = normalizedFiles.length > 0 && normalizedFiles.some((rel) => globs.some((g) => minimatch(rel, g)));
      if (!matched) continue;
    }
    const remaining = MAX_RULE_CHARS - totalChars;
    const clipped = body.length > remaining ? `${body.slice(0, remaining)}\n... [truncated]` : body;
    docs.push({
      source: relative(baseCwd, file).replace(/\\/g, "/"),
      globs,
      ...(keywords.length > 0 ? { keywords } : {}),
      body: clipped,
    });
    totalChars += clipped.length;
  }

  return docs;
}
