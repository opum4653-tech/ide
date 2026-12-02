#!/usr/bin/env node
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(fileURLToPath(import.meta.url), "../..");

const eslintScript =
  process.env.NINIDE_A11Y_ESLINT ?? join(repoRoot, "node_modules", "eslint", "bin", "eslint.js");

if (!existsSync(eslintScript)) {
  console.error(`Local eslint not found: ${eslintScript}\nRun \`pnpm install\` first.`);
  process.exit(1);
}

const files = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const targets = files.length ? files : ["src", "packages"];

const existing = targets.filter((t) => existsSync(join(repoRoot, t)));
if (existing.length === 0) {
  console.error(
    `None of the target paths exist: ${targets.join(", ")} -- gate refuses an empty run.\n` +
      `(If this runs in CI, verify working directory and target paths.)`,
  );
  process.exit(1);
}

const eslint = process.env.NINIDE_A11Y_ESLINT
  ? spawnSync(eslintScript, [...existing, "--no-warn-ignored", "-f", "json"], {
      cwd: repoRoot,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      shell: process.platform === "win32",
    })
  : spawnSync(process.execPath, [eslintScript, ...existing, "--no-warn-ignored", "-f", "json"], {
      cwd: repoRoot,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });

if (eslint.error) {
  console.error(`Failed to spawn eslint: ${eslint.error.message}`);
  process.exit(1);
}

if (eslint.status === 2) {
  console.error("eslint execution failed (exit code 2); failing gate:");
  console.error((eslint.stderr || eslint.stdout).slice(0, 2000));
  process.exit(1);
}

let report;
try {
  report = JSON.parse(eslint.stdout);
} catch {
  console.error("Unable to parse eslint JSON output:");
  console.error(eslint.stdout.slice(0, 2000) || eslint.stderr.slice(0, 2000));
  process.exit(1);
}

const byRule = new Map();
for (const file of report) {
  for (const msg of file.messages) {
    if (!msg.ruleId?.startsWith("jsx-a11y/")) continue;
    const rule = msg.ruleId;
    if (!byRule.has(rule)) byRule.set(rule, []);
     
    byRule.get(rule).push({
      path: relative(repoRoot, file.filePath),
      line: msg.line,
      column: msg.column,
    });
  }
}

const total = [...byRule.values()].reduce((a, list) => a + list.length, 0);

if (total === 0) {
  console.log("Accessibility gate passed: 0 jsx-a11y warnings.");
  process.exit(0);
}

console.error(`[a11y] ${total} jsx-a11y warning(s) across ${byRule.size} rule(s):\n`);
for (const [rule, list] of [...byRule].sort((a, b) => b[1].length - a[1].length)) {
  console.error(`  ${list.length}x  ${rule}`);
  for (const hit of list.slice(0, 10)) {
    console.error(`      ${hit.path}:${hit.line}:${hit.column}`);
  }
  if (list.length > 10) console.error(`      ... and ${list.length - 10} more`);
}
console.error(
  "\nFix the underlying accessibility issues instead of adding eslint-disable-next-line jsx-a11y/*.\n" +
    "If a specific rule is a verified false positive, document why in eslint.config.ts.",
);
process.exit(1);
