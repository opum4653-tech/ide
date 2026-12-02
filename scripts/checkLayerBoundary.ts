#!/usr/bin/env node
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(fileURLToPath(import.meta.url), "../..");

const TIER_BY_PACKAGE = {
   
  "@ninide/cordis": 0,
  "@ninide/renderer-host": 0,
  "@ninide/plugin-host": 0,
  "@ninide/plugin-sdk": 0,
  "@ninide/storage": 0,
  "@ninide/logging-main": 0,
  "@ninide/logging-renderer": 0,
  "@ninide/logging-shared": 0,
  "@ninide/shared-types": 0,

  "@ninide/auth-casdoor": 1,
  "@ninide/auth-permission": 1,
  "@ninide/files-kb": 1,
  "@ninide/team-team": 1,
  "@ninide/collaboration-coordinator": 1,
  "@ninide/collaboration-inbox": 1,
  "@ninide/collaboration-evidence": 1,
  "@ninide/collaboration-network": 1,
  "@ninide/collaboration-policy": 1,
  "@ninide/collaboration-protocol": 1,
  "@ninide/collaboration-room": 1,
  "@ninide/collaboration-task": 1,
  "@ninide/fs-fs-local": 1,
  "@ninide/capability-authorization": 1,
  "@ninide/capability-calendar": 1,
  "@ninide/capability-email": 1,
  "@ninide/capability-mcp-client": 1,
  "@ninide/capability-plan": 1,
  "@ninide/capability-folder-trust": 1,
  "@ninide/bundle-base": 1,
  "@ninide/core-session": 1,

  "@ninide/agent-rpc": 3,
  "@ninide/platform": 3,
};

const uiDir = join(repoRoot, "src/ninide/workbench/contrib");
if (existsSync(uiDir)) {
  for (const ent of readdirSync(uiDir, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const pkgPath = join(uiDir, ent.name, "package.json");
    if (!existsSync(pkgPath)) continue;
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
      if (typeof pkg.name === "string" && pkg.name.length > 0) {
        TIER_BY_PACKAGE[pkg.name] = 3;
      }
    } catch {}
  }
}

function targetTier(specifier) {
  const m = specifier.match(/^(@ninide\/[^/'"`]+)(?:\/(.+))?$/);
  if (!m) return null;
  const pkg = m[1];
  const subpath = m[2];
  const tier = TIER_BY_PACKAGE[pkg];
  if (tier === undefined) return null;
  if (tier === 1 && subpath === "renderer") return 2;
  return tier;
}

function* walkSrc(dir) {
  if (!existsSync(dir)) return;
  const stack = [dir];
  while (stack.length > 0) {
    const cur = stack.pop();
    let entries;
    try { entries = readdirSync(cur, { withFileTypes: true }); } catch { continue; }
    for (const ent of entries) {
      const full = join(cur, ent.name);
      if (ent.isDirectory()) {
        if (ent.name === "node_modules" || ent.name === "dist") continue;
        stack.push(full);
        continue;
      }
      if (!/\.(ts|tsx|mts|cts)$/.test(ent.name)) continue;
      yield full;
    }
  }
}

function fileToPackage(file) {
  const m = file.match(/packages\/[^/]+\/([^/]+)\/src\//);
  if (m) {
    return "@ninide/" + m[1].replace(/^ninide-/, "");
  }
  if (file.includes("/apps/")) return null;
  if (file.includes("/src/ninide/code/")) return null;
  if (file.includes("/src/")) return null;
  return null;
}

const ALLOWED = {
  0: new Set([0, 1, 2, 3]),
  1: new Set([0, 1]),   
  2: new Set([0, 1, 2, 3]),   
  3: new Set([0, 2, 3]),   
};

function isTypeOnlyLine(line) {
  if (/\bimport\s+type\s+/.test(line)) return true;
  if (/^\s*export\s+type\s+/.test(line)) return true;
   
  if (/\{\s*type\s+\w+/.test(line)) return true;
  if (/,\s*type\s+\w+\s*\}/.test(line)) return true;
   
  return false;
}

const violations = [];
let scannedFiles = 0;

for (const file of walkSrc(repoRoot)) {
  scannedFiles++;
  const fromPkg = fileToPackage(file);
  if (!fromPkg) continue;
  const fromTier = TIER_BY_PACKAGE[fromPkg];
  if (fromTier === undefined) continue;

  const text = readFileSync(file, "utf8");
  text.split("\n").forEach((line, i) => {
    const importMatch = line.match(/(?:from|import)\s+['"]([^'"]+)['"]/);
    if (!importMatch) return;
    const spec = importMatch[1];
    const targetT = targetTier(spec);
    if (targetT === null) return;
     
    const typeOnly = isTypeOnlyLine(line);
    const typeOnlyAllowed =
      typeOnly && fromTier >= 2 && targetT === 1;
    if (typeOnlyAllowed) return;
    if (!ALLOWED[fromTier].has(targetT)) {
      violations.push({
        file: file.replace(repoRoot + "/", ""),
        line: i + 1,
        from: fromPkg + " (Tier " + fromTier + ")",
        to: spec + " (Tier " + targetT + ")",
        text: line.trim(),
        isTypeOnly: typeOnly,
      });
    }
  });
}

console.log("[check-layer-boundary] scanned " + scannedFiles + " files");
if (violations.length === 0) {
  console.log("[check-layer-boundary] all imports respect 4-layer boundaries ✓");
  process.exit(0);
}

console.error("[check-layer-boundary] " + violations.length + " violation(s):");
for (const v of violations) {
  const marker = v.isTypeOnly ? "[TYPE-ONLY]" : "[VALUE-IMPORT]";
  console.error("  " + marker + " " + v.file + ":" + v.line + "  " + v.from + " → " + v.to);
  console.error("    " + v.text);
}
process.exit(1);
