#!/usr/bin/env node
 






























import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const SKIP = new Set(["node_modules", "out", "dist", ".turbo", ".git", "coverage"]);

function walk(dir, out = []) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (SKIP.has(entry)) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

 

const STYLE_ROOTS = [
  join(root, "src", "styles"),
  join(root, "packages", "ui"),
  join(root, "packages", "renderer"),
];
const STYLE_FILES = STYLE_ROOTS.flatMap((dir) => walk(dir)).filter((f) => f.endsWith(".css"));

const TSCONFIG_PATHS = [
  join(root, "tsconfig.json"),
];
const EXTRA_TOKEN_SOURCES = [
   
  ...walk(join(root, "packages", "ui", "ninide-ui-theme", "src")).filter((f) => /\.tsx?$/.test(f)),
  ...walk(join(root, "src", "lib")).filter((f) => /\.tsx?$/.test(f)),
  ...walk(join(root, "src", "stores")).filter((f) => /\.tsx?$/.test(f)),
];

const rel = (file) => relative(root, file).split(sep).join("/");

 

const defined = new Map();  
const used = new Map();  

 








function stripCssComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, " "));
}

function note(map, key, file) {
  if (!map.has(key)) map.set(key, new Set());
  map.get(key).add(rel(file));
}

for (const file of STYLE_FILES) {
  const source = stripCssComments(readFileSync(file, "utf8"));
  const lines = source.split("\n");

  for (const match of source.matchAll(/(^|[\s;{])(--wb-[a-z0-9-]+)\s*:/gm)) note(defined, match[2], file);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    for (const match of line.matchAll(/var\(\s*(--wb-[a-z0-9-]+)\s*(,)?/g)) {
      const token = match[1];
      if (!used.has(token)) used.set(token, []);
      used.get(token).push({ file: rel(file), line: i + 1, hasFallback: Boolean(match[2]), raw: line.trim().slice(0, 120) });
    }
  }
}

for (const file of EXTRA_TOKEN_SOURCES) {
  let source;
  try {
    source = readFileSync(file, "utf8");
  } catch {
    continue;
  }
  for (const match of source.matchAll(/["'`](--wb-[a-z0-9-]+)["'`]\s*[,:)]/g)) note(defined, match[1], file);
  for (const match of source.matchAll(/setProperty\(\s*["'`](--wb-[a-z0-9-]+)["'`]/g)) note(defined, match[1], file);
}

 
void TSCONFIG_PATHS;

const usedTokens = [...used.keys()].sort();
const definedTokens = [...defined.keys()].sort();

 
const broken = usedTokens
  .filter((token) => !defined.has(token))
  .map((token) => ({
    token,
    sites: used.get(token).filter((site) => !site.hasFallback),
    fallbackOnly: used.get(token).every((site) => site.hasFallback),
  }))
  .filter((entry) => entry.sites.length > 0)
  .sort((a, b) => b.sites.length - a.sites.length);

 
const fallbackOnly = usedTokens
  .filter((token) => !defined.has(token))
  .filter((token) => used.get(token).every((site) => site.hasFallback))
  .sort();

 
const dead = definedTokens.filter((token) => !used.has(token));

 
const multiplyDefined = definedTokens
  .map((token) => ({ token, files: [...defined.get(token)].sort() }))
  .filter((entry) => entry.files.length > 1)
  .sort((a, b) => b.files.length - a.files.length);

 
const byFile = new Map();
for (const [token, files] of defined) for (const file of files) byFile.set(file, (byFile.get(file) ?? 0) + 1);
const topDefiners = [...byFile.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);

const report = {
  totals: {
    styleFiles: STYLE_FILES.length,
    definedTokens: definedTokens.length,
    usedTokens: usedTokens.length,
     
    live: definedTokens.filter((t) => used.has(t)).length,
  },
   
  broken,
   
  fallbackOnly,
   
  dead,
   
  multiplyDefined,
  topDefiners,
  evidence: {
    broken: Object.fromEntries(broken.map((e) => [e.token, e.sites])),
    dead: dead.map((token) => ({ token, files: [...defined.get(token)] })),
    multiplyDefined: Object.fromEntries(multiplyDefined.map((e) => [e.token, e.files])),
  },
};

if (process.argv.includes("--json")) {
  console.log(JSON.stringify(report, null, 2));
} else {
  const t = report.totals;
  console.log("`--wb-*` 令牌审计(定义 vs 使用)\n");
  console.log(`  样式文件        ${t.styleFiles}`);
  console.log(`  已定义令牌      ${t.definedTokens}`);
  console.log(`  被使用令牌      ${t.usedTokens}`);
  console.log(`  活的(两者都有) ${t.live}`);
  console.log();
  console.log(`⚠ 用了但未定义且无 fallback  (${broken.length})  —— 声明会被静默丢弃`);
  if (broken.length === 0) console.log("  — 无");
  else for (const e of broken) {
    console.log(`  ${e.token}  (${e.sites.length} 处)`);
    for (const site of e.sites) console.log(`      ${site.file}:${site.line}  ${site.raw}`);
  }
  console.log();
  console.log(`未定义但有 fallback  (${fallbackOnly.length})`);
  console.log(fallbackOnly.length ? `  ${fallbackOnly.join(", ")}` : "  — 无");
  console.log();
  console.log(`定义了但没人用(死令牌)  (${dead.length})`);
  console.log(dead.length ? `  ${dead.slice(0, 40).join(", ")}${dead.length > 40 ? ` … 等 ${dead.length} 个` : ""}` : "  — 无");
  console.log();
  console.log(`被多个文件定义  (${multiplyDefined.length}) —— 谁赢取决于加载顺序`);
  for (const e of multiplyDefined.slice(0, 12)) console.log(`  ${e.token}  ← ${e.files.join("  |  ")}`);
  console.log();
  console.log("定义令牌最多的文件:");
  for (const [file, count] of topDefiners) console.log(`  ${String(count).padStart(4)}  ${file}`);
}

if (process.argv.includes("--check") && broken.length > 0) {
  const sites = broken.reduce((sum, e) => sum + e.sites.length, 0);
  console.error(`\n✗ ${broken.length} 个令牌被使用但从未定义(${sites} 处声明会被浏览器丢弃)。`);
  process.exit(1);
}
