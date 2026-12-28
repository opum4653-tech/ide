#!/usr/bin/env node
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(fileURLToPath(import.meta.url), "../..");
const uiDir = join(repoRoot, "src/app/workbench/contrib");

const STUB_PACKAGES = new Set([
  "chat/agentRpc",
  "workbench/platform",
  "chat/contract",
  "chat/state",
]);

const SUBPKG_ALIAS_OVERRIDES: Record<string, string> = {
  "settings/models": "@app/settingsModels",
  "files/tree": "@app/filesTree",
};

function listUiPackages() {
  if (!existsSync(uiDir)) return [];
  const found: string[] = [];
  for (const domainEnt of readdirSync(uiDir, { withFileTypes: true })) {
    if (!domainEnt.isDirectory()) continue;
    const domainDir = join(uiDir, domainEnt.name);
    if (existsSync(join(domainDir, "src")) || existsSync(join(domainDir, "tsconfig.json"))) {
      found.push(domainEnt.name);
    }
    for (const subEnt of readdirSync(domainDir, { withFileTypes: true })) {
      if (!subEnt.isDirectory()) continue;
      if (subEnt.name === "src" || subEnt.name === "browser" || subEnt.name === "common" || subEnt.name === "components" || subEnt.name === "electronBrowser") continue;
      const subDir = join(domainDir, subEnt.name);
      if (existsSync(join(subDir, "src")) || existsSync(join(subDir, "tsconfig.json"))) {
        found.push(`${domainEnt.name}/${subEnt.name}`);
      }
    }
  }
  return found.sort();
}

function packageName(dirName) {
  if (SUBPKG_ALIAS_OVERRIDES[dirName]) return SUBPKG_ALIAS_OVERRIDES[dirName];
  try {
    const pkg = JSON.parse(readFileSync(join(uiDir, dirName, "package.json"), "utf8"));
    if (typeof pkg.name === "string" && pkg.name.length > 0) return pkg.name;
  } catch {}
  const leaf = dirName.includes("/") ? dirName.slice(dirName.lastIndexOf("/") + 1) : dirName;
  return "@app/" + leaf;
}

function readTsconfig(configPath) {
  const raw = readFileSync(configPath, "utf8");
  let out = "";
  let i = 0;
  let inString = false;
  let stringQuote = "";
  let escape = false;
  while (i < raw.length) {
    const ch = raw[i];
    const next = raw[i + 1];
    if (inString) {
      out += ch;
      if (escape) {
        escape = false;
      } else if (ch === "\\") {
        escape = true;
      } else if (ch === stringQuote) {
        inString = false;
      }
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inString = true;
      stringQuote = ch;
      out += ch;
      i++;
      continue;
    }
    if (ch === "/" && next === "/") {
      while (i < raw.length && raw[i] !== "\n") i++;
      continue;
    }
    out += ch;
    i++;
  }
  return JSON.parse(out);
}

const allPackages = listUiPackages();
const packages = allPackages.filter((p) => !STUB_PACKAGES.has(p));
const tsconfig = readTsconfig(join(uiDir, "tsconfig.json"));
const aliasesConfig = readTsconfig(join(repoRoot, "build/tsconfigPackageBase.json"));
const tsconfigRefs = new Set(
  (tsconfig.references ?? []).map((r) => String(r.path ?? "").replace(/^\.\//, "").replace(/\/$/, ""))
);
const tsconfigPaths = aliasesConfig.compilerOptions?.paths ?? {};

let errors = 0;
let warnings = 0;

console.log("[verify-ui-boundaries] checking UI aggregate references...");
for (const refPath of tsconfigRefs) {
  if (!existsSync(join(uiDir, refPath, "tsconfig.json"))) {
    console.error("  INVALID reference: " + refPath);
    errors++;
  }
}

console.log("\n[verify-ui-boundaries] checking package.json#exports vs shared TypeScript paths...");
for (const dir of packages) {
  const pkgPath = join(uiDir, dir, "package.json");
  if (!existsSync(pkgPath)) continue;
  let pkg;
  try {
    pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
  } catch {
    continue;
  }
  const exports = pkg.exports ?? {};
  for (const subpath of Object.keys(exports)) {
    if (!subpath.startsWith(".")) continue;
    let seg = subpath.slice(1);
    if (seg.startsWith("/")) seg = seg.slice(1);
    if (seg === "" || seg === "package.json" || seg === "client" || seg === "invariant") continue;
    const alias = packageName(dir) + "/" + seg;
    if (!tsconfigPaths[alias]) {
      console.warn("  exports declares " + subpath + " but shared TypeScript paths miss " + alias);
      warnings++;
    }
  }
}

console.log("\n[verify-ui-boundaries] linting ui-* src for deep-relative back to root src/...");
const forbiddenDeepRelRe = /from\s+['"](\.\.\/){3,}src\//;
const violations = [];
for (const dir of packages) {
  const srcDir = join(uiDir, dir, "src");
  if (!existsSync(srcDir)) continue;
  const stack = [srcDir];
  while (stack.length > 0) {
    const cur = stack.pop();
    let entries;
    try { entries = readdirSync(cur, { withFileTypes: true }); } catch { continue; }
    for (const ent of entries) {
      const full = join(cur, ent.name);
      if (ent.isDirectory()) {
        stack.push(full);
        continue;
      }
      if (!/\.(ts|tsx|mts|cts)$/.test(ent.name)) continue;
      const text = readFileSync(full, "utf8");
      text.split("\n").forEach((line, i) => {
        if (forbiddenDeepRelRe.test(line)) {
          violations.push({ file: full, line: i + 1, text: line.trim() });
        }
      });
    }
  }
}
if (violations.length > 0) {
  console.error("\n  " + violations.length + " deep-relative violations:");
  for (const v of violations) {
    console.error("    " + v.file.replace(repoRoot + "/", "") + ":" + v.line + "  " + v.text);
  }
  errors++;
} else {
  console.log("  ok no deep-relative back to root src/");
}

const forbiddenAliasPrefixes = ["foundation/", "lib/", "stores/", "types/", "components/", "hooks/", "utils/", "assets/"];
const softViolations = [];
for (const dir of packages) {
  const srcDir = join(uiDir, dir, "src");
  if (!existsSync(srcDir)) continue;
  const stack = [srcDir];
  while (stack.length > 0) {
    const cur = stack.pop();
    let entries;
    try { entries = readdirSync(cur, { withFileTypes: true }); } catch { continue; }
    for (const ent of entries) {
      const full = join(cur, ent.name);
      if (ent.isDirectory()) {
        stack.push(full);
        continue;
      }
      if (!/\.(ts|tsx|mts|cts)$/.test(ent.name)) continue;
      const text = readFileSync(full, "utf8");
      text.split("\n").forEach((line, i) => {
        for (const sub of forbiddenAliasPrefixes) {
          const seg = sub.replace(/\/$/, "");
          const re = new RegExp("from\\s+['\"]@\\/" + seg + "(?=[\\s/'\"\\);,])", "");
          if (re.test(line)) {
            softViolations.push({ file: full, line: i + 1, sub });
            break;
          }
        }
      });
    }
  }
}
if (softViolations.length > 0) {
  console.log("\n  " + softViolations.length + " ui-* packages reference @/" + forbiddenAliasPrefixes.join("|@/") + " (shared forward aliases tracked for L4 extraction)");
}

console.log("\n[verify-ui-boundaries] summary: " + errors + " error(s), " + warnings + " warning(s), " + softViolations.length + " soft violation(s)");
console.log("[verify-ui-boundaries] registered packages:");
for (const p of allPackages) console.log("  - " + packageName(p) + (STUB_PACKAGES.has(p) ? " (stub)" : ""));
if (errors > 0) {
  process.exit(1);
}
process.exit(0);
