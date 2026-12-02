#!/usr/bin/env node
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const asJson = args.includes("--json");
const raw = args.find((arg) => !arg.startsWith("--"));

const version = raw?.trim().replace(/^v/, "");
if (!version) {
  console.error("usage: node --experimental-strip-types scripts/extractReleaseNotes.ts <version> [--json]");
  process.exit(1);
}

const changelogPath = join(repoRoot, "docs", "changelog.md");
if (!existsSync(changelogPath)) {
  if (asJson) console.log(JSON.stringify({ found: false, version, reason: "docs/changelog.md missing" }));
  process.exit(2);
}
const lines = readFileSync(changelogPath, "utf8").split(/\r?\n/);

const versionHeading = (line) => {
  const match = line.match(/^(#{2,4})\s+v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\b/);
  return match ? { level: match[1].length, version: match[2] } : null;
};

const HISTORY_BOUNDARY = /^(#{2,4})\s+(Earlier releases|早期版本)\s*$/i;
 
const MILESTONE_HEADING = /^(#{3,5})\s+(Milestone\b|里程碑)/i;

let start = -1;
let level = 0;
for (let index = 0; index < lines.length; index += 1) {
  const heading = versionHeading(lines[index]);
  if (heading?.version === version) {
    start = index;
    level = heading.level;
    break;
  }
}

if (start < 0) {
  if (asJson) console.log(JSON.stringify({ found: false, version, reason: "section not found" }));
  else console.error(`no section for v${version} in CHANGELOG.md`);
  process.exit(2);
}

const body = [];
for (let index = start + 1; index < lines.length; index += 1) {
  const line = lines[index];
  if (HISTORY_BOUNDARY.test(line)) break;
  const heading = versionHeading(line);
  if (heading && heading.level <= level) break;  
  if (MILESTONE_HEADING.test(line)) break;       
  body.push(line);
}

while (body.length && body[0].trim() === "") body.shift();
while (body.length && (body[body.length - 1].trim() === "" || body[body.length - 1].trim() === "---")) body.pop();

const notes = body.join("\n");
if (asJson) {
  console.log(JSON.stringify({ found: true, version, level, lineCount: body.length, notes }, null, 2));
} else {
  console.log(notes);
}
process.exit(0);
