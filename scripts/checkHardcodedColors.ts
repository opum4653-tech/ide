#!/usr/bin/env node
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readdirSync, readFileSync, statSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join, resolve, relative, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(fileURLToPath(import.meta.url), "../..");
const BASELINE_PATH = "scripts/colors/baseline.json";

const EXCLUDED = new Set([
  "src/ninide/workbench/browser/styles/tokens.css",
  "src/ninide/workbench/contrib/theme/src/themes.ts",
]);
 
const EXCLUDED_PREFIXES = [
  "src/ninide/platform/theme/common/colors/",
  "src/ninide/workbench/contrib/settings/src/HomePage.tsx",
  "src/ninide/workbench/contrib/experts/src/data/",
];

const SKIP_DIRS = new Set([
  "node_modules", "dist", ".moon", ".git", "_archive", ".worktrees", "coverage", "release",
]);
const SCAN_ROOTS = ["src", "packages"];
const HEX = /#[0-9a-fA-F]{3,8}\b/g;

function excluded(rel: string) {
  const norm = rel.replace(/\\/g, "/");
  return EXCLUDED.has(norm) || EXCLUDED_PREFIXES.some((p) => norm.startsWith(p));
}

function walk(dir, acc = []) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return acc;
  }
  for (const name of entries) {
    if (SKIP_DIRS.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, acc);
    else if (/\.(css|ts|tsx)$/.test(name) && !/\.(test|spec)\./.test(name)) acc.push(path);
  }
  return acc;
}

function isFallback(src, index) {
  return /var\(--[\w-]+\s*,\s*$/.test(src.slice(Math.max(0, index - 40), index));
}

const violations = new Map();  
const colorCounts = new Map();
for (const abs of SCAN_ROOTS.flatMap((r) => walk(join(repoRoot, r)))) {
  const rel = relative(repoRoot, abs);
  if (excluded(rel)) continue;
  const src = readFileSync(abs, "utf8");
  const hits = [];
  for (const m of src.matchAll(HEX)) {
    if (isFallback(src, m.index)) continue;
    const line = src.slice(0, m.index).split("\n").length;
    hits.push({ line, color: m[0].toLowerCase() });
    colorCounts.set(m[0].toLowerCase(), (colorCounts.get(m[0].toLowerCase()) || 0) + 1);
  }
  if (hits.length) violations.set(rel, hits);
}

const total = [...violations.values()].reduce((a, h) => a + h.length, 0);
const errors = [];
const updateBaseline = process.argv.includes("--update-baseline");
const baselineFile = join(repoRoot, BASELINE_PATH);
let baseline = { total: 0, files: {} };
if (existsSync(baselineFile)) {
  baseline = JSON.parse(readFileSync(baselineFile, "utf8"));
} else if (!updateBaseline) {
  errors.push(`基线文件缺失:${BASELINE_PATH}(用 --update-baseline 生成)`);
}

if (updateBaseline) {
  const prevTotal = baseline.total ?? 0;
  if (total > prevTotal) {
     
    console.error(
      `注意:基线从 ${prevTotal} 上浮到 ${total}。` +
      `这等于放弃 ${total - prevTotal} 处新债,确认是有意为之再提交。`,
    );
  }
  mkdirSync(dirname(baselineFile), { recursive: true });
  writeFileSync(
    baselineFile,
    `${JSON.stringify(
      {
        _comment:
          "棘轮基线,由 `node --experimental-strip-types scripts/checkHardcodedColors.ts --update-baseline` 生成。" +
          "硬编码色值只能减少:新增即失败。上浮基线等于放弃这笔债,请单独评审。",
        total,
        files: Object.fromEntries(
          [...violations]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([f, hits]) => [f, hits.length]),
        ),
      },
      null,
      2,
    )}\n`,
  );
  console.log(`基线已更新:${total} 处 / ${violations.size} 个文件`);
} else {
  const allowed = baseline.total ?? 0;
  if (total > allowed) {
    const perFile = baseline.files ?? {};
    const grew = [];
    for (const [file, hits] of violations) {
      const before = perFile[file] ?? 0;
      if (hits.length > before) {
        grew.push(`  ${file}: ${before} → ${hits.length}`);
        for (const h of hits.slice(before)) grew.push(`      L${h.line} ${h.color}`);
      }
    }
    errors.push(
      `[hardcoded-color] 新增 ${total - allowed} 处不可主题化的字面色值。\n` +
      `深色主题会重定义 token,字面量不会跟着变 —— 请改用 var(--wb-*)。\n` +
      `若这处颜色确实是数据(插画/目录),请把文件加进脚本顶部的 EXCLUDED 并写明理由。\n` +
      grew.slice(0, 40).join("\n"),
    );
  } else if (total < allowed) {
    console.warn(
      `硬编码色值降到 ${total}(基线 ${allowed})—— ` +
      "跑 `node --experimental-strip-types scripts/checkHardcodedColors.ts --update-baseline` 收紧棘轮。",
    );
  }
}

for (const e of errors) console.error(`ERROR ${e}`);
if (errors.length > 0) {
  console.error(`\n硬编码色值门禁失败:${errors.length} 个错误。`);
  process.exit(1);
}
console.log(
  `硬编码色值门禁通过:${total} 处 / ${violations.size} 个文件 / ${colorCounts.size} 种颜色` +
  `(基线 ${baseline.total ?? total})。`,
);
