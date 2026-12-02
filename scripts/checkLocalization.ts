#!/usr/bin/env node
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readdirSync, readFileSync, statSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join, resolve, relative, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(fileURLToPath(import.meta.url), "../..");

const PRODUCT_LOCALES = ["zh-CN", "en-US"];
const KERNEL_DICT_DIR = "src/ninide/workbench/contrib/locale/src/dictionaries";
const BASELINE_PATH = "scripts/localization/baseline.json";

const DICTIONARIES = [
  {
    name: "product",
    files: Object.fromEntries(PRODUCT_LOCALES.map((l) => [l, `src/ninide/workbench/browser/locales/${l}.json`])),
  },
  {
    name: "kernel",
    files: Object.fromEntries(
      PRODUCT_LOCALES.map((l) => [l, `${KERNEL_DICT_DIR}/${l}.json`]),
    ),
  },
];

const SKIP_DIRS = new Set([
  "node_modules", "dist", ".moon", ".git", "_archive", ".worktrees", "coverage", "release",
]);
const SCAN_ROOTS = ["src", "packages"];
const CJK = /[㐀-䶿一-鿿豈-﫿]/;
const PLACEHOLDER = /\{(\w+)\}/g;

const errors = [];
const warnings = [];
const fail = (msg) => errors.push(msg);
const warn = (msg) => warnings.push(msg);

function flatten(node, prefix = "", out = {}) {
  for (const [k, v] of Object.entries(node)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) flatten(v, key, out);
    else if (typeof v === "string") out[key] = v;
    else fail(`${key}: 词表叶子必须是字符串,收到 ${typeof v}`);
  }
  return out;
}

function loadDict(path) {
  if (!existsSync(join(repoRoot, path))) {
    fail(`词表文件缺失:${path}`);
    return {};
  }
  try {
    return flatten(JSON.parse(readFileSync(join(repoRoot, path), "utf8")));
  } catch (err) {
    fail(`词表不是合法 JSON:${path} — ${err.message}`);
    return {};
  }
}

const loaded = DICTIONARIES.map((d) => ({
  name: d.name,
  byLocale: Object.fromEntries(
    Object.entries(d.files).map(([locale, path]) => [locale, loadDict(path)]),
  ),
}));

for (const dict of loaded) {
  const [ref, ...rest] = Object.keys(dict.byLocale);
  for (const locale of rest) {
    const a = dict.byLocale[ref];
    const b = dict.byLocale[locale];
    for (const key of Object.keys(a)) {
      if (!(key in b)) fail(`[${dict.name}] ${locale} 缺少 key "${key}"(${ref} 里有)`);
    }
    for (const key of Object.keys(b)) {
      if (!(key in a)) fail(`[${dict.name}] ${ref} 缺少 key "${key}"(${locale} 里有)`);
    }
    for (const key of Object.keys(a)) {
      if (!(key in b)) continue;
      const pa = [...a[key].matchAll(PLACEHOLDER)].map((m) => m[1]).sort().join(",");
      const pb = [...b[key].matchAll(PLACEHOLDER)].map((m) => m[1]).sort().join(",");
      if (pa !== pb) {
        fail(`[${dict.name}] "${key}" 占位符不一致:${ref}={${pa}} vs ${locale}={${pb}}`);
      }
    }
  }
}

for (const locale of Object.keys(loaded[0].byLocale)) {
  const product = loaded[0].byLocale[locale] ?? {};
  const kernel = loaded[1].byLocale[locale] ?? {};
  for (const key of Object.keys(kernel)) {
    if (!(key in product)) continue;
    if (product[key] !== kernel[key]) {
      fail(
        `[duplicate] "${key}" 在 ${locale} 下两套词表取值不一致:` +
        `product=${JSON.stringify(product[key])} kernel=${JSON.stringify(kernel[key])}`,
      );
    }
  }
}

for (const dict of loaded) {
  for (const [locale, entries] of Object.entries(dict.byLocale)) {
    if (locale.startsWith("zh")) continue;
    for (const [key, value] of Object.entries(entries)) {
      if (CJK.test(value)) fail(`[untranslated] [${dict.name}] ${locale} "${key}" 仍是中文:${value}`);
    }
  }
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
    else if (/\.(ts|tsx)$/.test(name) && !/\.(test|spec)\./.test(name)) acc.push(path);
  }
  return acc;
}

const sourceFiles = SCAN_ROOTS.flatMap((r) => walk(join(repoRoot, r)));

const knownKeys = new Set();
for (const dict of loaded) {
  for (const entries of Object.values(dict.byLocale)) {
    for (const key of Object.keys(entries)) knownKeys.add(key);
  }
}

const referenced = new Set();
for (const abs of sourceFiles) {
  const src = readFileSync(abs, "utf8");
  const rel = relative(repoRoot, abs);
  for (const m of src.matchAll(/\b(?:t|useT|translate|tIn)\(\s*"([a-zA-Z0-9_.-]+)"/g)) {
    referenced.add(m[1]);
    if (!knownKeys.has(m[1])) {
      fail(`[missing-key] ${rel} 引用了 "${m[1]}",但任何词表里都没有这个 key(t() 会把 key 原文渲染到界面上)`);
    }
  }
}

const HARDCODE_PATTERNS = [
  />([^<>{}\n]*[一-鿿][^<>{}\n]*)</g,           
  /\b(?:title|label|placeholder|aria-label|alt|description|heading)\s*=\s*"([^"]*[一-鿿][^"]*)"/g,
];

const hardcoded = new Map();  
for (const abs of sourceFiles) {
  const src = readFileSync(abs, "utf8");
  let count = 0;
  for (const re of HARDCODE_PATTERNS) {
    for (const _ of src.matchAll(re)) count += 1;
  }
  if (count > 0) hardcoded.set(relative(repoRoot, abs), count);
}
const hardcodedTotal = [...hardcoded.values()].reduce((a, b) => a + b, 0);

const unusedKeys = [...knownKeys].filter((k) => !referenced.has(k)).sort();
if (unusedKeys.length > 0) {
  warn(
    `词表里有 ${unusedKeys.length} 个 key 没有被任何 t()/useT() 字面量引用` +
    `(UI 可能仍在写死中文):${unusedKeys.slice(0, 8).join(", ")}${unusedKeys.length > 8 ? " …" : ""}`,
  );
}

const updateBaseline = process.argv.includes("--update-baseline");
const baselineFile = join(repoRoot, BASELINE_PATH);
let baseline = { hardcodedTotal: 0, files: {} };
if (existsSync(baselineFile)) {
  baseline = JSON.parse(readFileSync(baselineFile, "utf8"));
} else if (!updateBaseline) {
  fail(`基线文件缺失:${BASELINE_PATH}(用 --update-baseline 生成)`);
}

if (updateBaseline) {
  const next = {
    _comment:
      "棘轮基线,由 `node --experimental-strip-types scripts/checkLocalization.ts --update-baseline` 生成。" +
      "硬编码文案只能减少:新增即失败。刻意调高基线等于放弃这笔债,请单独评审。",
    hardcodedTotal,
    files: Object.fromEntries([...hardcoded].sort(([a], [b]) => a.localeCompare(b))),
  };
  mkdirSync(dirname(baselineFile), { recursive: true });
  writeFileSync(baselineFile, `${JSON.stringify(next, null, 2)}\n`);
  console.log(`基线已更新:${hardcodedTotal} 处 / ${hardcoded.size} 个文件`);
} else {
  const allowed = baseline.hardcodedTotal ?? 0;
  if (hardcodedTotal > allowed) {
    const perFile = baseline.files ?? {};
    const grew = [];
    for (const [file, count] of hardcoded) {
      if (count > (perFile[file] ?? 0)) grew.push(`  ${file}: ${perFile[file] ?? 0} → ${count}`);
    }
    fail(
      `[hardcoded-cjk] 硬编码中文 ${hardcodedTotal} 处,超过基线 ${allowed}。\n` +
      `新增的部分要改成 t("key") + 词表条目;若确实要保留,先想清楚为什么。\n` +
      (grew.length ? `增长的文件:\n${grew.slice(0, 20).join("\n")}` : ""),
    );
  } else if (hardcodedTotal < allowed) {
    warn(
      `硬编码中文降到 ${hardcodedTotal}(基线 ${allowed})—— ` +
      "跑 `node --experimental-strip-types scripts/checkLocalization.ts --update-baseline` 收紧棘轮。",
    );
  }
}

for (const w of warnings) console.warn(`warn  ${w}`);
for (const e of errors) console.error(`ERROR ${e}`);

if (errors.length > 0) {
  console.error(`\ni18n 门禁失败:${errors.length} 个错误,${warnings.length} 个警告。`);
  process.exit(1);
}
console.log(
  `i18n 门禁通过:${knownKeys.size} 个 key / ${PRODUCT_LOCALES.length} 个 locale / ` +
  `${sourceFiles.length} 个源文件,硬编码中文 ${hardcodedTotal} 处(基线 ${baseline.hardcodedTotal ?? hardcodedTotal})。`,
);
