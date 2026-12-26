#!/usr/bin/env node
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ALLOWLIST_PATH = join(ROOT, "docs/architecture/allowlist.json");
const ELECTRON_MAIN_DEFAULT = 800;
const ELECTRON_INDEX_DEFAULT = 1500;
const MODULE_DEFAULT = 800;
const TYPESCRIPT_EXTS = new Set([".ts", ".tsx"]);

const violations = [];
const checked = { electron: 0, workspace: 0 };

function readAllowlist() {
  if (!existsSync(ALLOWLIST_PATH)) return [];
  try {
    const raw = JSON.parse(readFileSync(ALLOWLIST_PATH, "utf8"));
    if (!Array.isArray(raw?.entries)) return [];
    return raw.entries;
  } catch (err) {
    console.error(`[check-architecture] failed to parse ${ALLOWLIST_PATH}:`, err.message);
    return [];
  }
}

function limitFor(relPath, defaultLimit, allowlist) {
  let matched = defaultLimit;
  for (const entry of allowlist) {
    if (entry?.path !== relPath) continue;
    if (typeof entry.limit === "number" && entry.limit > matched) {
      matched = entry.limit;
    }
  }
  return matched;
}

function visit(dir, extensions, allowlist, trackElectron) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === "node_modules" || e.name === "target" || e.name === "dist" || e.name === "test" || e.name === "tests") continue;
      visit(p, extensions, allowlist, trackElectron);
      continue;
    }
    if (!e.isFile()) continue;

    if (p.endsWith(".test.ts") || p.endsWith(".test.tsx") || p.endsWith(".d.ts")) continue;
    const dot = p.lastIndexOf(".");
    if (dot < 0) continue;
    if (!extensions.has(p.slice(dot))) continue;
    const stat = statSync(p);
    const lines = countLines(p);
    const rel = relative(ROOT, p).replace(/\\/g, "/");
    const isElectronMain = rel.startsWith("src/app/code/electronMain/");
    const defaultLimit = rel === "src/app/code/electronMain/index.ts"
      ? ELECTRON_INDEX_DEFAULT
      : isElectronMain
        ? ELECTRON_MAIN_DEFAULT
        : MODULE_DEFAULT;
    const allowed = limitFor(rel, defaultLimit, allowlist);
    if (lines > allowed) {
      const entry = allowlist.find((x) => x?.path === rel);
      violations.push({
        path: rel,
        lines,
        limit: allowed,
        defaultLimit,
        allowed: !!entry,
        reason: entry?.reason,
        size: stat.size,
      });
    }
    if (trackElectron && isElectronMain) checked.electron++;
    checked.workspace++;
  }
}

function countLines(p) {
  let n = 0;
  const text = readFileSync(p, "utf8");
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) n++;
  }
  if (text.length && !text.endsWith("\n")) n++;
  return n;
}

const allowlist = readAllowlist();
visit(join(ROOT, "src"), TYPESCRIPT_EXTS, allowlist, true);
if (existsSync(join(ROOT, "extensions"))) visit(join(ROOT, "extensions"), TYPESCRIPT_EXTS, allowlist, false);
if (existsSync(join(ROOT, "packages"))) visit(join(ROOT, "packages"), TYPESCRIPT_EXTS, allowlist, false);

const result = {
  schema: "app.architecture-budget.v1",
  checkedAt: new Date().toISOString(),
  limits: {
    electronMainDefault: ELECTRON_MAIN_DEFAULT,
    electronMainIndex: ELECTRON_INDEX_DEFAULT,
    moduleDefault: MODULE_DEFAULT,
  },
  counts: checked,
  violations: violations.map((v) => ({
    path: v.path,
    lines: v.lines,
    limit: v.limit,
    allowed: v.allowed,
    defaultLimit: v.defaultLimit,
    reason: v.reason,
  })),
  passed: violations.length === 0,
};

const out = process.argv.includes("--json")
  ? JSON.stringify(result, null, 2)
  : format(result);

console.log(out);
process.exit(result.passed ? 0 : 1);

function format(r) {
  const lines = [];
  lines.push(`architecture budget — checked ${r.counts.electron} electronMain / ${r.counts.workspace} total TS/TSX files`);
  lines.push(`limits: module ${r.limits.moduleDefault} LOC, electron-main/index.ts ${r.limits.electronMainIndex} LOC`);
  if (r.violations.length === 0) {
    lines.push("✓ all files within budget");
  } else {
    lines.push(`✗ ${r.violations.length} violation(s):`);
    for (const v of r.violations) {
      const tag = v.allowed ? "allowlisted" : "OVER";
      lines.push(`  [${tag}] ${v.path}: ${v.lines} lines > ${v.limit}${v.reason ? ` — ${v.reason}` : ""}`);
    }
  }
  return lines.join("\n");
}
