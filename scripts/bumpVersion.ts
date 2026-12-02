#!/usr/bin/env node
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFileSync, writeFileSync, existsSync, globSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

const args = process.argv.slice(2);
const flags = new Set(args.filter((arg) => arg.startsWith("--")));
const positionals = args.filter((arg) => !arg.startsWith("--"));
const dryRun = flags.has("--dry-run");
const asJson = flags.has("--json");

const readJson = (relative) => JSON.parse(readFileSync(join(repoRoot, relative), "utf8"));

const currentVersion = readJson("package.json").version;

if (flags.has("--current")) {
  console.log(currentVersion);
  process.exit(0);
}

const nextVersion = positionals[0]?.trim().replace(/^v/, "");
if (!nextVersion) {
  console.error("usage: node --experimental-strip-types scripts/bumpVersion.ts <version> [--dry-run] [--json]");
  process.exit(1);
}
if (!SEMVER_RE.test(nextVersion)) {
  console.error(`invalid semver: ${nextVersion}`);
  process.exit(1);
}
if (nextVersion === currentVersion) {
  console.error(`target version equals current version (${currentVersion}); nothing to do`);
  process.exit(1);
}

function workspaceGlobs() {
  const globs = [];
  let inPackages = false;
  for (const line of readFileSync(join(repoRoot, "pnpm-workspace.yaml"), "utf8").split(/\r?\n/)) {
    if (/^packages:/.test(line)) { inPackages = true; continue; }
    if (!inPackages) continue;
    const entry = line.match(/^\s+-\s+'([^']+)'\s*$/);
    if (entry) { globs.push(entry[1]); continue; }
    if (/^\S/.test(line)) break;
  }
  return globs;
}

const manifestPaths = new Set(["package.json"]);
for (const glob of workspaceGlobs()) {
  if (glob === ".") continue;
  const pattern = `${glob}/package.json`;
  for (const hit of globSync(pattern, { cwd: repoRoot, exclude: (name) => name === "node_modules" })) {
    manifestPaths.add(hit);
  }
}
for (const service of ["services/casdoor-resource-gateway/package.json"]) {
  if (existsSync(join(repoRoot, service))) manifestPaths.add(service);
}

const isFixture = (relative) => relative.includes("fixtures/") || relative.includes("tests/fixtures/");

const SITES = [
   
  ...[
    "extensions/hello",
    "extensions/toolbar",
    "extensions/slash",
  ].flatMap((dir) => [
    {
      path: `${dir}/manifest.json`,
      why: "Sample extension manifest version (each plugin declares its own version)",
      rewrite: (t) => t.replace(/("version":\s*")[0-9][^"]*(")/, `$1${nextVersion}$2`),
    },
    {
      path: `${dir}/index.tsx`,
      why: "Sample extension defineExtension version",
      rewrite: (t) => t.replace(/(version:\s*")[0-9][^"]*(")/, `$1${nextVersion}$2`),
    },
  ]),

  {
    path: "src/ninide/code/electronMain/ipc/index.ts",
    why: "Pi extension marketplace hostVersion should read app.getVersion(), never a hardcoded literal",
    expectNoLiteral: /(hostVersion:\s*")[0-9][^"]*(")/,
  },
  {
    path: "apps/ninide-website/src/app/layout.tsx",
    why: "Website JSON-LD softwareVersion should read SITE_VERSION, never a hardcoded literal",
    expectNoLiteral: /(softwareVersion:\s*')[0-9][^']*(')/,
  },
  {
    path: "apps/ninide-website/src/components/DownloadView.tsx",
    why: "Website installer filenames should interpolate SITE_VERSION, never a hardcoded literal",
    expectNoLiteral: /(NinIDE-)[0-9]+\.[0-9]+\.[0-9]+|(ninide_)[0-9]+\.[0-9]+\.[0-9]+/,
  },
  {
    path: "apps/ninide-website/src/lib/i18n.ts",
    why: "Website i18n chip / installLabel should interpolate SITE_VERSION_TAG, never a hardcoded literal",
    expectNoLiteral: /(chip:\s*`v)[0-9]+\.[0-9]+\.[0-9]+|(installLabel:\s*'[^']*?v)[0-9]+\.[0-9]+\.[0-9]+/,
  },
  {
    path: "scripts/electron/_probe-r23-onboarding-surface.ts",
    why: "R23 runtime probe should read APP_VERSION, never a hardcoded literal",
    expectNoLiteral: /lastSeen === "[0-9]\.[0-9]+\.[0-9]+"/,
  },
  {
    path: "scripts/electron/_probe-r23-onboarding-surface.test.ts",
    why: "R23 CI probe wrapper should read APP_VERSION, never a hardcoded literal",
    expectNoLiteral: /toContain\("[0-9]+\.[0-9]+\.[0-9]+"\)/,
  },
  {
    path: "scripts/electron/probeDmg.ts",
    why: "DMG probe should read APP_VERSION, never a hardcoded literal",
    expectNoLiteral: /\/Volumes\/NinIDE [0-9]+\.[0-9]+\.[0-9]+/,
  },
  {
    path: "scripts/electron/probeDmg2.ts",
    why: "DMG probe v2 should read APP_VERSION, never a hardcoded literal",
    expectNoLiteral: /\/Volumes\/NinIDE [0-9]+\.[0-9]+\.[0-9]+/,
  },
  {
    path: "packages/capability/mcpClient/src/index.ts",
    why: "MCP client SDK metadata should read its own package.json, never a hardcoded literal",
    expectNoLiteral: /\{\s*name:\s*"ninide",\s*version:\s*"[0-9][^"]*"\s*\}/,
  },
];

const changes = [];
const problems = [];

for (const relative of [...manifestPaths].sort()) {
  if (isFixture(relative)) continue;
  const absolute = join(repoRoot, relative);
  if (!existsSync(absolute)) continue;
  const raw = readFileSync(absolute, "utf8");
  let manifest;
  try {
    manifest = JSON.parse(raw);
  } catch (error) {
    problems.push(`${relative}: not valid JSON (${error.message})`);
    continue;
  }
   
  if (manifest.version !== currentVersion) continue;
  const indent = raw.match(/^\{\r?\n(\s+)"/)?.[1] ?? "  ";
  const written = JSON.stringify({ ...manifest, version: nextVersion }, null, indent) + (raw.endsWith("\n") ? "\n" : "");
  changes.push({ path: relative, kind: "manifest", why: "package.json version" });
  if (!dryRun) writeFileSync(absolute, written, "utf8");
}

for (const site of SITES) {
  const absolute = join(repoRoot, site.path);
  if (!existsSync(absolute)) {
    problems.push(`${site.path}: missing (${site.why})`);
    continue;
  }
  const before = readFileSync(absolute, "utf8");
  if (site.expectNoLiteral) {
     
    if (site.expectNoLiteral.test(before)) {
      problems.push(`${site.path}: hard-coded version detected; should read from ${site.why}`);
    } else {
      changes.push({ path: site.path, kind: "guard", why: site.why });
    }
    continue;
  }
  const after = site.rewrite(before);
  if (after === before) continue;
  changes.push({ path: site.path, kind: "site", why: site.why });
  if (!dryRun) writeFileSync(absolute, after, "utf8");
}

if (!dryRun) {
  for (const change of changes) {
    if (change.kind === "guard") continue;  
    const text = readFileSync(join(repoRoot, change.path), "utf8");
    if (change.kind === "manifest") {
      try {
        if (JSON.parse(text).version !== nextVersion) problems.push(`${change.path}: version did not stick`);
      } catch {
        problems.push(`${change.path}: became invalid JSON after write`);
      }
    } else if (!text.includes(nextVersion)) {
      problems.push(`${change.path}: ${nextVersion} not present after rewrite`);
    }
  }
}

const report = {
  schema: "ninide.version-bump.v1",
  from: currentVersion,
  to: nextVersion,
  dryRun,
  changeCount: changes.length,
  changes,
  problems,
};

if (asJson) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`${dryRun ? "[dry-run] would bump" : "bumped"} ${currentVersion} → ${nextVersion} across ${changes.length} file(s):`);
  for (const change of changes) console.log(`  • ${change.path} — ${change.why}`);
  if (problems.length) {
    console.error(`\n${problems.length} problem(s):`);
    for (const problem of problems) console.error(`  ✗ ${problem}`);
  }
}
process.exit(problems.length ? 2 : 0);
