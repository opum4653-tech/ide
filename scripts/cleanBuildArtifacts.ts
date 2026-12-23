#!/usr/bin/env node
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const repoRoot = process.cwd();

const targets = [
  { path: "dist/main",                why: "esbuild main & worker bundle" },
  { path: "dist/preload",             why: "esbuild preload bundle" },
  { path: "dist/renderer",            why: "esbuild renderer bundle" },
  { path: "release",                  why: "Inno Setup installer & staged payload" },
  { path: "build/icon.iconset",       why: "transient sips scratch directory" },
];

let removed = 0;
for (const target of targets) {
  const absolute = resolve(repoRoot, target.path);
  if (!existsSync(absolute)) continue;
  try {
    await rm(absolute, { recursive: true, force: true });
    console.log(`✓ removed ${target.path} (${target.why})`);
    removed += 1;
  } catch (error) {
    console.warn(`✗ failed to remove ${target.path}:`, error.message);
  }
}

if (removed === 0) {
  console.log("clean:build — nothing to remove");
} else {
  console.log(`clean:build — removed ${removed} target(s)`);
}
