#!/usr/bin/env node
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve, extname } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = resolve(fileURLToPath(import.meta.url), "..");
const repoRoot = process.env.APP_IPC_GATE_ROOT
  ? resolve(process.env.APP_IPC_GATE_ROOT)
  : resolve(scriptDir, "..");

const MAIN_DIR = join(repoRoot, "src", "app", "code", "electronMain");
const PRELOAD_FILE = join(repoRoot, "src", "app", "code", "electronPreload", "index.ts");
const BASELINE_FILE = join(repoRoot, "scripts", "ipcStubBaseline.json");
const UI_DIRS = ["src", "src/app/workbench/contrib", "packages/bundle"].map((d) => join(repoRoot, d));

const LIST_ALL = process.argv.includes("--list");

function fail(message) {
  console.error(message);
  process.exit(1);
}

const REMOVAL_MESSAGE = /throw\s+new\s+Error\(\s*[`"'][^)]*(?:removed|retired|\u5df2\u79fb\u9664|\u5df2\u4e0b\u7ebf|has been retired)/i;
 
const INDIRECT_THROW = /throw\s+new\s+Error\(\s*([A-Za-z_$][\w$]*)\s*\)/;

function classifyBody(body, fileSource) {
  const hasThrow = /throw\s+new\s+Error\(/.test(body);
  const returnsEmpty = /return\s+(?:null|undefined)\s*;/m.test(body);
  const hasAwait = /\bawait\b/.test(body);
  if (REMOVAL_MESSAGE.test(body)) return "removed";
  const indirect = body.match(INDIRECT_THROW);
  if (indirect && fileSource) {
    const definition = new RegExp(`const\\s+${indirect[1]}\\s*=\\s*[\\s\\S]{0,200}?(?:removed|retired|\\u5df2\\u79fb\\u9664|\\u5df2\\u4e0b\\u7ebf)`);
    if (definition.test(fileSource)) return "removed";
  }
  if (returnsEmpty && !hasAwait && !hasThrow) return "stub";
  return "real";
}

function isCommentLine(lineText) {
  return /^\s*(?:\*|\/\/|\/\*)/.test(lineText);
}

const REGISTRATION_SITE = /(?:register\w*|wrapIpcHandler|ipcMain\s*\.\s*(?:handle|on))\s*\(\s*$/;

function readMainHandlers() {
  if (!existsSync(MAIN_DIR)) fail(`Main directory not found: ${MAIN_DIR}`);
  const handlers = new Map();  
  const rank = { real: 0, stub: 1, removed: 2 };
  for (const file of walk(MAIN_DIR)) {
    const source = readFileSync(file, "utf8");

    const matches = [...source.matchAll(CHANNEL_LITERAL)];
    matches.forEach((match, i) => {
      const start = match.index ?? 0;
      const linePrefix = source.slice(source.lastIndexOf("\n", start) + 1, start);
      if (isCommentLine(linePrefix)) return;  

      const lookback = source.slice(Math.max(0, start - 120), start);

      if (!REGISTRATION_SITE.test(lookback)) return;
      const nextStart = i + 1 < matches.length ? matches[i + 1].index ?? source.length : source.length;
      const body = source.slice(start, Math.min(nextStart, start + 800));
      const line = source.slice(0, start).split("\n").length;
      const kind = classifyBody(body, source);
      const atRegistrationSite = true;  
      const prev = handlers.get(match[1]);

      if (
        !prev
        || (atRegistrationSite && !prev.atRegistrationSite)
        || (atRegistrationSite === prev.atRegistrationSite && rank[kind] > rank[prev.kind])
      ) {
        handlers.set(match[1], { kind, file: relative(repoRoot, file), line, atRegistrationSite });
      }
    });
  }
  return handlers;
}

const CHANNEL_LITERAL = /["'`]([A-Za-z][A-Za-z0-9_:.\-/]{2,80})["'`]/g;

function readExportedChannelArray(filePath, constName) {
  if (!existsSync(filePath)) return [];
  const src = readFileSync(filePath, "utf8");
  const m = src.match(new RegExp(`export\\s+const\\s+${constName}\\s*=\\s*\\[([\\s\\S]*?)\\]`));
  if (!m) return [];
  const uncommented = m[1].split("\n").map((l) => l.replace(/\/\/.*$/, "")).join("\n");
  return [...uncommented.matchAll(CHANNEL_LITERAL)].map((x) => x[1]);
}

function readAllowlist() {
  if (!existsSync(PRELOAD_FILE)) fail(`Preload file not found: ${PRELOAD_FILE}`);
  const source = readFileSync(PRELOAD_FILE, "utf8");
  const block = source.match(/allowedInvokeChannels[^=]*=\s*new Set\(\[([\s\S]*?)\]/);
  if (!block) fail("Could not locate allowedInvokeChannels array in preload/index.ts");
  const channels = new Set();

  const uncommented = block[1]
    .split("\n")
    .map((line) => line.replace(/\/\/.*$/, ""))
    .join("\n");
  for (const match of uncommented.matchAll(CHANNEL_LITERAL)) channels.add(match[1]);

  if (/\.\.\.AGENT_BRIDGE_INVOKE_CHANNELS\b/.test(uncommented)) {
    const agentBridgeFile = join(repoRoot, "src", "app", "platform", "agent", "common", "agentBridge.ts");
    for (const ch of readExportedChannelArray(agentBridgeFile, "AGENT_BRIDGE_INVOKE_CHANNELS")) {
      channels.add(ch);
    }
  }
  const ipcAllowlistFile = join(repoRoot, "src", "app", "code", "electronPreload", "ipcAllowlist.ts");
  for (const spreadName of ["SESSION_FILE_REVIEW_INVOKE_CHANNELS", "BROWSER_INVOKE_CHANNELS"]) {
    if (new RegExp(`\\.\\.\\.${spreadName}\\b`).test(uncommented)) {
      for (const ch of readExportedChannelArray(ipcAllowlistFile, spreadName)) {
        channels.add(ch);
      }
    }
  }

  if (channels.size === 0) fail("allowedInvokeChannels parsed 0 entries (parser failure)");
  return channels;
}

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "fixtures" || entry === "__tests__") continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if ([".ts", ".tsx", ".mts", ".mjs"].includes(extname(full)) && !/\.test\.[cm]?tsx?$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

const INVOKE_CALL = /\.?invoke(?:<[^>()]*>)?\s*\(\s*["'`]([A-Za-z][A-Za-z0-9_:.\-/]{2,80})["'`]/g;

function readReferencedChannels(allowlist) {
  const referenced = new Map();  
  const uiFiles = UI_DIRS.flatMap((d) => walk(d));
  for (const file of uiFiles) {
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(CHANNEL_LITERAL)) {
      const channel = match[1];
      if (!allowlist.has(channel) || referenced.has(channel)) continue;
      const line = source.slice(0, match.index ?? 0).split("\n").length;
      referenced.set(channel, { where: `${relative(repoRoot, file)}:${line}`, viaCall: false });
    }
    for (const match of source.matchAll(INVOKE_CALL)) {
      const channel = match[1];
      const line = source.slice(0, match.index ?? 0).split("\n").length;
      const where = `${relative(repoRoot, file)}:${line}`;
       
      referenced.set(channel, { where, viaCall: true });
    }
  }
  return referenced;
}

function readCallsOutsideAllowlist(allowlist) {
  const outside = new Map();
  for (const file of UI_DIRS.flatMap((d) => walk(d))) {
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(INVOKE_CALL)) {
      const channel = match[1];
      if (allowlist.has(channel) || outside.has(channel)) continue;
      const line = source.slice(0, match.index ?? 0).split("\n").length;
      outside.set(channel, `${relative(repoRoot, file)}:${line}`);
    }
  }
  return outside;
}

function readBaseline() {
  if (!existsSync(BASELINE_FILE)) return { removedButReferenced: {} };
  const parsed = JSON.parse(readFileSync(BASELINE_FILE, "utf8"));
  return { removedButReferenced: parsed.removedButReferenced ?? {} };
}

const allowlist = readAllowlist();
const handlers = readMainHandlers();
const referenced = readReferencedChannels(allowlist);
const outsideAllowlist = readCallsOutsideAllowlist(allowlist);
const baseline = readBaseline();

const fakeSuccess = [];    
const unregistered = [];   
const removedReferenced = [];  
const deadStubs = [];      

for (const [channel, ref] of referenced) {
  const handler = handlers.get(channel);
  if (!handler) { unregistered.push({ channel, where: ref.where }); continue; }
  if (handler.kind === "stub") fakeSuccess.push({ channel, where: ref.where, ...handler });
  else if (handler.kind === "removed") removedReferenced.push({ channel, where: ref.where, ...handler });
}

for (const [channel, handler] of handlers) {
  if (handler.kind === "stub" && !referenced.has(channel)) deadStubs.push({ channel, ...handler });
}

const problems = [];

for (const [channel, where] of outsideAllowlist) {
  problems.push(
    `[channel-not-allowlisted] ${channel} -- invoked by UI at ${where}, but not permitted in src/app/code/electronPreload/index.ts ` +
    `(runtime will reject with preload-not-loaded). Add to allowlist with handler or remove the caller.`,
  );
}
for (const item of fakeSuccess) {
  problems.push(
    `[fake-success-stub] ${item.channel} -- invoked by UI at ${item.where}, but ${item.file}:${item.line} is an empty stub ` +
    `returning null. Implement the handler or remove the UI caller.`,
  );
}
for (const item of unregistered) {
  problems.push(`[missing-handler] ${item.channel} -- invoked by UI at ${item.where}, but not registered in src/app/code/electronMain.`);
}

const declared = baseline.removedButReferenced;
for (const item of removedReferenced) {
  if (!(item.channel in declared)) {
    problems.push(
      `[undeclared-removed-channel] ${item.channel} -- invoked by UI at ${item.where}, handler throws retired error. ` +
      `Document reason in scripts/ipcStubBaseline.json under removedButReferenced if intentional.`,
    );
  }
}
const stillReferenced = new Set(removedReferenced.map((i) => i.channel));
for (const channel of Object.keys(declared)) {
  if (!stillReferenced.has(channel)) {
    problems.push(
      `[stale-baseline] ${channel} is listed in baseline, but no UI caller references it anymore. Remove it from ${relative(repoRoot, BASELINE_FILE)}.`,
    );
  }
}

console.log(
  `IPC stub gate: scanned ${handlers.size} registered channel(s) / ${allowlist.size} allowlist entry(s) / ` +
  `${referenced.size} UI-referenced channel(s).`,
);
console.log(
  `  UI+stub=${fakeSuccess.length} · UI+missing=${unregistered.length} · ` +
  `retired(baselined ${Object.keys(declared).length})=${removedReferenced.length} · unreferenced-stubs=${deadStubs.length}`,
);

if (LIST_ALL && deadStubs.length > 0) {
  console.log("\nUnreferenced stubs (dead surface; cleanup recommended):");
  for (const item of deadStubs) console.log(`  ${item.channel}  ${item.file}:${item.line}`);
}
if (LIST_ALL && removedReferenced.length > 0) {
  console.log("\nRetired channels still referenced by UI:");
  for (const item of removedReferenced) console.log(`  ${item.channel}  <- ${item.where}  ${item.file}:${item.line}`);
}

if (problems.length > 0) {
  console.error(`\nFound ${problems.length} IPC stub issue(s):\n`);
  for (const problem of problems) console.error(`  * ${problem}`);
  console.error("\nSilent null stubs mislead the UI into believing an action succeeded.");
  process.exit(1);
}

console.log("\nIPC stub gate passed: no UI-referenced stubs or undeclared retired channels.");
