#!/usr/bin/env node
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HEADER = [
  "/*---------------------------------------------------------------------------------------------",
  " *  Copyright (c) NinIDE Corporation. All rights reserved.",
  " *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.",
  " *--------------------------------------------------------------------------------------------*/",
].join("\n");

const TARGET_DIRS = ["src", "electron", "packages", "scripts"];
const TARGET_EXTS = new Set([".ts", ".tsx", ".css", ".js", ".mjs", ".cjs"]);
const SKIP_DIRS = new Set(["node_modules", "dist", ".git", ".worktrees", "out", "build"]);

const repoRoot = resolve(fileURLToPath(import.meta.url), "../..");

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      walk(full, out);
    } else if (TARGET_EXTS.has(extname(entry).toLowerCase())) {
      out.push(full);
    }
  }
  return out;
}

function collapseBlankLines(text) {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const normalized = text.replace(/\r\n/g, "\n");
  const collapsed = normalized
    .replace(/^\n+/, "")
    .replace(/\n[ \t]*\n(?:[ \t]*\n)+/g, "\n\n")
    .replace(/\n+$/, "\n");
  return eol === "\r\n" ? collapsed.replace(/\n/g, "\r\n") : collapsed;
}

function processFile(filePath) {
  const raw = readFileSync(filePath, "utf8");
  const eol = raw.includes("\r\n") ? "\r\n" : "\n";
  let body = raw.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");

  // Preserve leading shebang or CSS @charset
  let prefix = "";
  const shebangMatch = body.match(/^(#![^\n]+\n)/);
  if (shebangMatch) {
    prefix = shebangMatch[1];
    body = body.slice(prefix.length);
  } else {
    const charsetMatch = body.match(/^(@charset\s+"[^"]+";\s*\n)/i);
    if (charsetMatch) {
      prefix = charsetMatch[1];
      body = body.slice(prefix.length);
    }
  }

  // Remove any existing NinIDE header to keep updates idempotent
  const hasUpstreamCopyright =
    /Copyright\s*\(c\)\s+(?!NinIDE\b)[^\n]+/i.test(body.slice(0, 600));

  if (!hasUpstreamCopyright) {
    body = body.replace(
      /^\s*\/\*-{10,}\n(?:\s*\*[^\n]*\n)*?\s*\*-{10,}\*\/\s*\n?/,
      (block) => (/NinIDE Corporation/i.test(block) ? "" : block),
    );
  }

  body = body.replace(/^\n+/, "");
  body = body.replace(/\n[ \t]*\n(?:[ \t]*\n)+/g, "\n\n");
  if (body.length > 0 && !body.endsWith("\n")) {
    body += "\n";
  }

  let next;
  if (hasUpstreamCopyright) {
    next = `${prefix}${body}`;
  } else {
    next = `${prefix}${HEADER}\n\n${body}`;
  }

  if (eol === "\r\n") {
    next = next.replace(/\n/g, "\r\n");
  }

  if (next !== raw) {
    writeFileSync(filePath, next, "utf8");
    return { changed: true, upstream: hasUpstreamCopyright };
  }
  return { changed: false, upstream: hasUpstreamCopyright };
}

let total = 0;
let updated = 0;
let upstreamPreserved = 0;

for (const dir of TARGET_DIRS) {
  const absDir = join(repoRoot, dir);
  let files = [];
  try {
    files = walk(absDir);
  } catch {
    continue;
  }
  for (const file of files) {
    total++;
    const res = processFile(file);
    if (res.changed) updated++;
    if (res.upstream) upstreamPreserved++;
  }
}

console.log(
  `[apply-license-headers] scanned=${total} updated=${updated} upstreamPreserved=${upstreamPreserved}`,
);
