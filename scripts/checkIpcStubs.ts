#!/usr/bin/env node
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve, extname } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = resolve(fileURLToPath(import.meta.url), "..");
const repoRoot = process.env.NINIDE_IPC_GATE_ROOT
  ? resolve(process.env.NINIDE_IPC_GATE_ROOT)
  : resolve(scriptDir, "..");

const MAIN_DIR = join(repoRoot, "src", "ninide", "code", "electronMain");
const PRELOAD_FILE = join(repoRoot, "src", "ninide", "code", "electronPreload", "index.ts");
const BASELINE_FILE = join(repoRoot, "scripts", "ipcStubBaseline.json");
const UI_DIRS = ["src", "src/ninide/workbench/contrib", "packages/bundle"].map((d) => join(repoRoot, d));

const LIST_ALL = process.argv.includes("--list");

function fail(message) {
  console.error(message);
  process.exit(1);
}

const REMOVAL_MESSAGE = /throw\s+new\s+Error\(\s*[`"'][^)]*(?:removed|retired|已移除|已下线|has been retired)/i;
 
const INDIRECT_THROW = /throw\s+new\s+Error\(\s*([A-Za-z_$][\w$]*)\s*\)/;

function classifyBody(body, fileSource) {
  const hasThrow = /throw\s+new\s+Error\(/.test(body);
  const returnsEmpty = /return\s+(?:null|undefined)\s*;/m.test(body);
  const hasAwait = /\bawait\b/.test(body);
  if (REMOVAL_MESSAGE.test(body)) return "removed";
  const indirect = body.match(INDIRECT_THROW);
  if (indirect && fileSource) {
    const definition = new RegExp(`const\\s+${indirect[1]}\\s*=\\s*[\\s\\S]{0,200}?(?:removed|retired|已移除|已下线)`);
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
  if (!existsSync(MAIN_DIR)) fail(`找不到 main 目录:${MAIN_DIR}`);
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

function readAllowlist() {
  if (!existsSync(PRELOAD_FILE)) fail(`找不到 preload:${PRELOAD_FILE}`);
  const source = readFileSync(PRELOAD_FILE, "utf8");
  const block = source.match(/allowedInvokeChannels[^=]*=\s*new Set\(\[([\s\S]*?)\]/);
  if (!block) fail("在 preload/index.ts 里找不到 allowedInvokeChannels 数组");
  const channels = new Set();

  const uncommented = block[1]
    .split("\n")
    .map((line) => line.replace(/\/\/.*$/, ""))
    .join("\n");
  for (const match of uncommented.matchAll(CHANNEL_LITERAL)) channels.add(match[1]);
  if (channels.size === 0) fail("allowedInvokeChannels 解析出 0 条 —— 解析坏了(测试 fixture 也要求非空)");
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
    `[通道不在 allowlist] ${channel} — UI 在 ${where} 调用它,但 src/ninide/code/electronPreload/index.ts 没放行,` +
    `运行时会被 preload 直接拒绝(preload-not-loaded)。要么把通道接回来(处理器 + allowlist),要么删掉调用点。`,
  );
}
for (const item of fakeSuccess) {
  problems.push(
    `[假成功] ${item.channel} — UI 在 ${item.where} 调用它,但 ${item.file}:${item.line} 是空桩。` +
    `UI 会拿到 null 并当作成功。要么接真实实现,要么让 UI 停止调用。`,
  );
}
for (const item of unregistered) {
  problems.push(`[无处理器] ${item.channel} — UI 在 ${item.where} 调用它,但 src/ninide/code/electronMain 里没有注册。`);
}

const declared = baseline.removedButReferenced;
for (const item of removedReferenced) {
  if (!(item.channel in declared)) {
    problems.push(
      `[未登记的显式移除] ${item.channel} — UI 在 ${item.where} 调用它,实现是"已移除"抛出。` +
      `若知情保留,请把原因写进 scripts/ipc-stub-baseline.json 的 removedButReferenced。`,
    );
  }
}
const stillReferenced = new Set(removedReferenced.map((i) => i.channel));
for (const channel of Object.keys(declared)) {
  if (!stillReferenced.has(channel)) {
    problems.push(
      `[基线腐烂] ${channel} 登记在 baseline 里,但已经没有 UI 引用它了(或实现变了)。请从 ${relative(repoRoot, BASELINE_FILE)} 删除该条。`,
    );
  }
}

console.log(
  `IPC 桩门禁:扫描 ${handlers.size} 个已注册通道 / ${allowlist.size} 条 allowlist / ` +
  `${referenced.size} 个被 UI 引用的通道。`,
);
console.log(
  `  UI 引用+空桩 ${fakeSuccess.length} · UI 引用+无处理器 ${unregistered.length} · ` +
  `显式移除(已登记 ${Object.keys(declared).length}) ${removedReferenced.length} · 无引用空桩 ${deadStubs.length}`,
);

if (LIST_ALL && deadStubs.length > 0) {
  console.log("\n无 UI 引用的空桩(死面,建议清理但不阻塞):");
  for (const item of deadStubs) console.log(`  ${item.channel}  ${item.file}:${item.line}`);
}
if (LIST_ALL && removedReferenced.length > 0) {
  console.log("\n显式移除但 UI 仍引用(需按阶段偿还):");
  for (const item of removedReferenced) console.log(`  ${item.channel}  ← ${item.where}  ${item.file}:${item.line}`);
}

if (problems.length > 0) {
  console.error(`\n发现 ${problems.length} 个问题:\n`);
  for (const problem of problems) console.error(`  • ${problem}`);
  console.error("\n这类缺陷的共同后果是「用户以为做成了,其实没发生」——不要用注释或 toast 文案绕过它。");
  process.exit(1);
}

console.log("\nIPC 桩门禁通过:没有被 UI 引用的空桩,也没有未登记的显式移除。");
