#!/usr/bin/env node
 






























import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const SKIP = new Set(["node_modules", "__tests__", "out", "dist", ".turbo", ".git"]);

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (SKIP.has(entry)) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.tsx?$/.test(entry)) out.push(full);
  }
  return out;
}

const SCAN_ROOTS = ["src/ninide/workbench/ui", "src"];
const files = SCAN_ROOTS.flatMap((dir) => {
  try {
    return walk(join(root, dir));
  } catch {
    return [];
  }
});

const rel = (file) => file.slice(root.length + 1);

 









function skipGenerics(source, startIndex) {
  let i = startIndex;
  while (i < source.length && /\s/.test(source[i])) i++;
  if (source[i] !== "<") return i;
  let depth = 0;
  let inString = null;
  let escape = false;
  for (; i < source.length; i++) {
    const ch = source[i];
    if (inString) {
      if (escape) escape = false;
      else if (ch === "\\") escape = true;
      else if (ch === inString) inString = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") { inString = ch; continue; }
    if (ch === "<") depth++;
    else if (ch === ">") {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return startIndex;
}

 
function balancedRegion(source, openParenIndex) {
  let depth = 0;
  let inString = null;
  let escape = false;
  for (let i = openParenIndex; i < source.length; i++) {
    const ch = source[i];
    if (inString) {
      if (escape) escape = false;
      else if (ch === "\\") escape = true;
      else if (ch === inString) inString = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") { inString = ch; continue; }
    if (ch === "(") depth++;
    else if (ch === ")") {
      depth--;
      if (depth === 0) return source.slice(openParenIndex, i + 1);
    }
  }
  return source.slice(openParenIndex, Math.min(source.length, openParenIndex + 4000));
}

const declared = new Map();
const registered = new Map();
const consumed = new Map();

function note(map, key, file) {
  if (!key || key === "root") return;
  if (!map.has(key)) map.set(key, new Set());
  map.get(key).add(rel(file));
}

 

const NAMESPACED = /^[a-z][a-zA-Z0-9-]*\.[a-zA-Z0-9.*_-]+$/;

for (const file of files) {
  const source = readFileSync(file, "utf8");

   
  const declIndex = source.indexOf('declare module "@ninide/ui-slots"');
  if (declIndex >= 0) {
    const region = source.slice(declIndex);
    for (const match of region.matchAll(/^\s{4,}"([^"]+)"\s*:/gm)) note(declared, match[1], file);
  }

   
   
   
   
   
   
   
   
   
   
   
   
  const hasRegisterCall = source.includes(".slots.register(");
  if (hasRegisterCall) {
    for (const name of source.matchAll(/\bname:\s*["']([a-z][a-zA-Z0-9.*_-]*\.[a-zA-Z0-9.*_-]+)["']/g)) {
      note(registered, name[1], file);
    }
  }
  for (const match of source.matchAll(/\.slots\.register\(/g)) {
    const region = balancedRegion(source, match.index + match[0].length - 1);
    for (const name of region.matchAll(/\bname:\s*["']([^"']+)["']/g)) note(registered, name[1], file);
  }

   
  const CONSUMERS = ["useSlotComponent", "useSlotComponents", "useSlotEntries", "useSlotPayloads", "useSlotHook", "renderSlotEntry"];
  for (const fn of CONSUMERS) {
     
     
     
     
    for (const match of source.matchAll(new RegExp(`\\b${fn}\\b`, "g"))) {
      const openParen = skipGenerics(source, match.index + match[0].length);
      if (source[openParen] !== "(") continue;
      const region = balancedRegion(source, openParen);
       
      const afterGenerics = skipGenerics(source, openParen + 1);
      const literal = source.slice(afterGenerics).match(/^["'`]([^"'`]+)["'`]/);
      if (literal) note(consumed, literal[1], file);
    }
  }
}

const keys = (map) => [...map.keys()].sort();
const pct = (part, whole) => (whole === 0 ? 100 : Math.round((part / whole) * 100));

const declaredOnly = keys(declared).filter((k) => !registered.has(k));
const declaredNotConsumed = keys(declared).filter((k) => !consumed.has(k));
const registeredUndeclared = keys(registered).filter((k) => !declared.has(k) && NAMESPACED.test(k));
const consumedUndeclared = keys(consumed).filter((k) => !declared.has(k) && NAMESPACED.test(k));
const legacySingleSegment = [...new Set([...keys(registered), ...keys(consumed)])].filter((k) => !NAMESPACED.test(k)).sort();
const wired = keys(declared).filter((k) => registered.has(k) && consumed.has(k));

const report = {
  totals: {
    declared: declared.size,
    registered: registered.size,
    consumed: consumed.size,
     
    wired: wired.length,
    filesScanned: files.length,
  },
  coverage: {
    registeredPct: pct(keys(declared).filter((k) => registered.has(k)).length, declared.size),
    consumedPct: pct(keys(declared).filter((k) => consumed.has(k)).length, declared.size),
    wiredPct: pct(wired.length, declared.size),
  },
  wired,
   
  declaredOnly,
   
  declaredNotConsumed,
   
  typeHoles: [...new Set([...registeredUndeclared, ...consumedUndeclared])].sort(),
   
  legacySingleSegment,
  evidence: {
    declaredOnly: Object.fromEntries(declaredOnly.map((k) => [k, [...declared.get(k)]])),
    declaredNotConsumed: Object.fromEntries(declaredNotConsumed.map((k) => [k, [...declared.get(k)]])),
    typeHoles: Object.fromEntries(
      [...new Set([...registeredUndeclared, ...consumedUndeclared])]
        .sort()
        .map((k) => [k, { declaredBy: [], registeredBy: [...(registered.get(k) ?? [])], consumedBy: [...(consumed.get(k) ?? [])] }]),
    ),
  },
};

if (process.argv.includes("--json")) {
  console.log(JSON.stringify(report, null, 2));
} else {
  const t = report.totals;
  console.log("槽位三态审计(声明 / 注册 / 消费)\n");
  console.log(`  扫描文件   ${t.filesScanned}`);
  console.log(`  声明       ${t.declared}`);
  console.log(`  注册       ${t.registered}`);
  console.log(`  消费       ${t.consumed}`);
  console.log(`  三态齐备   ${t.wired}  (${report.coverage.wiredPct}% of declared)`);
  console.log();
  const section = (title, list) => {
    console.log(`${title}  (${list.length})`);
    if (list.length === 0) console.log("  — 无");
    else for (const k of list) console.log(`  ${k}`);
    console.log();
  };
  section("三态齐备 —— 真正活的槽位", wired);
  section("声明了但没人注册 —— 消费方会拿到兜底组件", declaredOnly);
  section("声明了但没人消费 —— 注册了也不会渲染", declaredNotConsumed);
  section("⚠ 类型漏洞(用了但没声明)", report.typeHoles);
  section("遗留单段槽位名(未命名空间)", legacySingleSegment);
}

if (process.argv.includes("--check") && report.typeHoles.length > 0) {
  console.error(`\n✗ ${report.typeHoles.length} 个槽位被注册/消费但未在 SlotMap 声明 —— 类型系统看不见它们。`);
  process.exit(1);
}
