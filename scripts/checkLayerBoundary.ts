#!/usr/bin/env node
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(fileURLToPath(import.meta.url), "../..");

const TIER_BY_PACKAGE = {
   
  "@app/cordis": 0,
  "@app/rendererHost": 0,
  "@app/pluginHost": 0,
  "@app/pluginSdk": 0,
  "@app/storage": 0,
  "@app/loggingMain": 0,
  "@app/loggingRenderer": 0,
  "@app/loggingShared": 0,
  "@app/sharedTypes": 0,

  "@app/authCasdoor": 1,
  "@app/authPermission": 1,
  "@app/filesKb": 1,
  "@app/teamTeam": 1,
  "@app/collaborationCoordinator": 1,
  "@app/collaborationInbox": 1,
  "@app/collaborationEvidence": 1,
  "@app/collaborationNetwork": 1,
  "@app/collaborationPolicy": 1,
  "@app/collaborationProtocol": 1,
  "@app/collaborationRoom": 1,
  "@app/collaborationTask": 1,
  "@app/fsFsLocal": 1,
  "@app/capabilityAuthorization": 1,
  "@app/capabilityCalendar": 1,
  "@app/capabilityEmail": 1,
  "@app/capabilityMcpClient": 1,
  "@app/capabilityPlan": 1,
  "@app/capabilityFolderTrust": 1,
  "@app/bundleBase": 1,
  "@app/coreSession": 1,

  "@app/agentRpc": 3,
  "@app/platform": 3,
};

const uiDir = join(repoRoot, "src/app/workbench/contrib");
if (existsSync(uiDir)) {
  for (const ent of readdirSync(uiDir, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const kebab = ent.name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
    TIER_BY_PACKAGE["@app/" + kebab] = 3;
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
  const m = specifier.match(/^(@app\/[^/'"`]+)(?:\/(.+))?$/);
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

function fileToPackage(rawFile) {
  const file = rawFile.replace(/\\/g, "/");
  if (file.includes("/src/app/platform/extensions/common/cordis.ts")) return "@app/cordis";
  if (file.includes("/src/app/platform/extensions/common/pluginSdk/")) return "@app/pluginSdk";
  if (file.includes("/src/app/platform/extensions/common/pluginHost/") || file.includes("/src/app/platform/extensions/node/pluginHost/")) return "@app/pluginHost";
  if (file.includes("/src/app/platform/extensions/common/bundle/")) return "@app/bundleBase";
  if (file.includes("/src/app/platform/rendererHost/")) return "@app/rendererHost";
  if (file.includes("/src/app/platform/storage/")) return "@app/storage";
  if (file.includes("/src/app/platform/log/common/")) return "@app/loggingShared";
  if (file.includes("/src/app/platform/log/browser/")) return "@app/loggingRenderer";
  if (file.includes("/src/app/platform/log/node/")) return "@app/loggingMain";
  if (file.includes("/src/app/platform/types/")) return "@app/sharedTypes";
  if (file.includes("/src/app/platform/authentication/common/permission")) return "@app/authPermission";
  if (file.includes("/src/app/platform/authentication/node/authorization")) return "@app/capabilityAuthorization";
  if (file.includes("/src/app/platform/authentication/")) return "@app/authCasdoor";
  if (file.includes("/src/app/platform/files/")) return "@app/filesKb";
  if (file.includes("/src/app/platform/workspaceTrust/")) return "@app/capabilityFolderTrust";
  if (file.includes("/src/app/platform/mcp/")) return "@app/capabilityMcpClient";
  if (file.includes("/src/app/platform/calendar/")) return "@app/capabilityCalendar";
  if (file.includes("/src/app/platform/email/")) return "@app/capabilityEmail";
  if (file.includes("/src/app/platform/sessions/")) return "@app/coreSession";
  if (file.includes("/src/app/platform/collaboration/common/protocol.ts")) return "@app/collaborationProtocol";
  if (file.includes("/src/app/platform/collaboration/common/inbox.ts")) return "@app/collaborationInbox";
  if (file.includes("/src/app/platform/collaboration/common/policy.ts")) return "@app/collaborationPolicy";
  if (file.includes("/src/app/platform/collaboration/common/room.ts")) return "@app/collaborationRoom";
  if (file.includes("/src/app/platform/collaboration/common/task.ts")) return "@app/collaborationTask";
  if (file.includes("/src/app/platform/collaboration/common/evidence/")) return "@app/collaborationEvidence";
  if (file.includes("/src/app/platform/collaboration/common/coordinator/")) return "@app/collaborationCoordinator";
  if (file.includes("/src/app/platform/collaboration/node/network/")) return "@app/collaborationNetwork";
  const uiMatch = file.match(/\/src\/app\/workbench\/contrib\/([^/]+)\/src\//);
  if (uiMatch) {
    const pkgPath = join(uiDir, uiMatch[1], "package.json");
    if (existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
        if (typeof pkg.name === "string") return pkg.name;
      } catch {}
    }
  }
  const m = file.match(/packages\/[^/]+\/([^/]+)\/src\//);
  if (m) {
    return "@app/" + m[1].replace(/^app-/, "");
  }
  if (file.includes("/apps/")) return null;
  if (file.includes("/src/app/code/")) return null;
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
  const normFile = file.replace(/\\/g, "/");
  const text = readFileSync(file, "utf8");

  if (normFile.includes("/src/app/workbench/") && !/\.test\.tsx?$/.test(normFile)) {
    text.split("\n").forEach((line, i) => {
      const importMatch = line.match(/(?:from|import)\s+['"]([^'"]+)['"]/);
      if (!importMatch) return;
      const spec = importMatch[1];
      if (/^node:|electronMain/.test(spec)) {
        violations.push({
          file: normFile.replace(repoRoot.replace(/\\/g, "/") + "/", ""),
          line: i + 1,
          from: "workbench (Browser)",
          to: spec,
          text: line.trim(),
          isTypeOnly: isTypeOnlyLine(line),
        });
      }
    });
  }

  const fromPkg = fileToPackage(file);
  if (!fromPkg) continue;
  const fromTier = TIER_BY_PACKAGE[fromPkg];
  if (fromTier === undefined) continue;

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
