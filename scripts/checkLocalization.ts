#!/usr/bin/env node
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readdirSync, readFileSync, statSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join, resolve, relative, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(fileURLToPath(import.meta.url), "../..");

const PRODUCT_LOCALES = ["en-US"];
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
  "node_modules", "dist", "target", ".moon", ".git", "_archive", ".worktrees", "coverage", "release",
]);
const SCAN_ROOTS = ["src", "packages"];
const ALL_CJK_ROOTS = ["src", "packages", "crates", "extensions", "build", "scripts"];
const CJK = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u3000-\u303f\uff00-\uffef]/;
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
    else fail(`${key}: dictionary leaf must be string, received ${typeof v}`);
  }
  return out;
}

function loadDict(path) {
  if (!existsSync(join(repoRoot, path))) {
    fail(`Missing dictionary file: ${path}`);
    return {};
  }
  try {
    return flatten(JSON.parse(readFileSync(join(repoRoot, path), "utf8")));
  } catch (err) {
    fail(`Invalid dictionary JSON: ${path} -- ${err.message}`);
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
      if (!(key in b)) fail(`[${dict.name}] ${locale} missing key "${key}" (present in ${ref})`);
    }
    for (const key of Object.keys(b)) {
      if (!(key in a)) fail(`[${dict.name}] ${ref} missing key "${key}" (present in ${locale})`);
    }
    for (const key of Object.keys(a)) {
      if (!(key in b)) continue;
      const pa = [...a[key].matchAll(PLACEHOLDER)].map((m) => m[1]).sort().join(",");
      const pb = [...b[key].matchAll(PLACEHOLDER)].map((m) => m[1]).sort().join(",");
      if (pa !== pb) {
        fail(`[${dict.name}] "${key}" placeholder mismatch: ${ref}={${pa}} vs ${locale}={${pb}}`);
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
        `[duplicate] "${key}" value differs in ${locale}: ` +
        `product=${JSON.stringify(product[key])} kernel=${JSON.stringify(kernel[key])}`,
      );
    }
  }
}

for (const dict of loaded) {
  for (const [locale, entries] of Object.entries(dict.byLocale)) {
    for (const [key, value] of Object.entries(entries)) {
      if (CJK.test(value)) fail(`[untranslated] [${dict.name}] ${locale} "${key}" contains CJK: ${value}`);
    }
  }
}

function walk(dir, acc = [], exts = /\.(ts|tsx)$/) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return acc;
  }
  for (const name of entries) {
    if (SKIP_DIRS.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, acc, exts);
    else if (exts.test(name) && !/\.(test|spec)\./.test(name)) acc.push(path);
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
      fail(`[missing-key] ${rel} references "${m[1]}", which does not exist in any dictionary`);
    }
  }
}

const cjkFiles = ALL_CJK_ROOTS.flatMap((r) =>
  walk(join(repoRoot, r), [], /\.(ts|tsx|js|jsx|mjs|rs|md|json|css|html)$/),
);

const hardcoded = new Map();
for (const abs of cjkFiles) {
  const src = readFileSync(abs, "utf8");
  const lines = src.split(/\r?\n/);
  let count = 0;
  for (const line of lines) {
    if (CJK.test(line)) count += 1;
  }
  if (count > 0) hardcoded.set(relative(repoRoot, abs).replace(/\\/g, "/"), count);
}
const hardcodedTotal = [...hardcoded.values()].reduce((a, b) => a + b, 0);

const unusedKeys = [...knownKeys].filter((k) => !referenced.has(k)).sort();
if (unusedKeys.length > 0) {
  warn(
    `${unusedKeys.length} dictionary key(s) have no literal t()/useT() reference: ` +
    `${unusedKeys.slice(0, 8).join(", ")}${unusedKeys.length > 8 ? " ..." : ""}`,
  );
}

const updateBaseline = process.argv.includes("--update-baseline");
const baselineFile = join(repoRoot, BASELINE_PATH);
let baseline = { hardcodedTotal: 0, files: {} };
if (existsSync(baselineFile)) {
  baseline = JSON.parse(readFileSync(baselineFile, "utf8"));
} else if (!updateBaseline) {
  fail(`Baseline file missing: ${BASELINE_PATH} (run with --update-baseline to generate)`);
}

if (updateBaseline) {
  const next = {
    _comment:
      "Ratchet baseline generated by `node --experimental-strip-types scripts/checkLocalization.ts --update-baseline`. Zero raw CJK characters allowed.",
    hardcodedTotal,
    files: Object.fromEntries([...hardcoded].sort(([a], [b]) => a.localeCompare(b))),
  };
  mkdirSync(dirname(baselineFile), { recursive: true });
  writeFileSync(baselineFile, `${JSON.stringify(next, null, 2)}\n`);
  console.log(`Baseline updated: ${hardcodedTotal} CJK line(s) across ${hardcoded.size} file(s)`);
} else {
  const allowed = baseline.hardcodedTotal ?? 0;
  if (hardcodedTotal > allowed) {
    const details = [...hardcoded.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([file, count]) => `  ${file}: ${count} line(s)`)
      .slice(0, 30);
    fail(
      `[hardcoded-cjk] Found ${hardcodedTotal} raw CJK line(s) across codebase (allowed baseline: ${allowed}).\n` +
      `Route UI copy via @ninide/nls localize(...) and keep codebase free of raw CJK.\n` +
      (details.length ? details.join("\n") : ""),
    );
  } else if (hardcodedTotal < allowed) {
    warn(
      `Raw CJK lines decreased to ${hardcodedTotal} (baseline ${allowed}) -- ` +
      "run `node --experimental-strip-types scripts/checkLocalization.ts --update-baseline` to tighten the ratchet.",
    );
  }
}

for (const w of warnings) console.warn(`warn  ${w}`);
for (const e of errors) console.error(`ERROR ${e}`);

if (errors.length > 0) {
  console.error(`\ni18n gate failed: ${errors.length} error(s), ${warnings.length} warning(s).`);
  process.exit(1);
}
console.log(
  `i18n gate passed: ${knownKeys.size} key(s) / ${PRODUCT_LOCALES.length} locale(s) / ` +
  `${cjkFiles.length} scanned file(s), ${hardcodedTotal} raw CJK line(s) (baseline ${baseline.hardcodedTotal ?? hardcodedTotal}).`,
);
