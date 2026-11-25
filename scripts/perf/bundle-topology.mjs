#!/usr/bin/env node
 















import { readdir, readFile, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(fileURLToPath(import.meta.url), "..", "..", "..");
const rendererAssetsDir = join(repoRoot, "dist", "renderer", "assets");
const indexHtmlPath = join(repoRoot, "dist", "renderer", "index.html");

const MB = 1024 * 1024;

 
 
 
 
 
 
 
 
 
 
 
 
 
 
 
 
 
 
 
 
 
 
 
const BUDGETS = {
  entryChunkMB: 5.0,
  totalRendererMB: 37,
   
   
   
   
  firstScreenMB: 6.0,
   
   
   
  heavyChunkMinMB: 0.1,
};

const HEAVY_CHUNK_NAMES = ["markdown", "katex", "mermaid", "cytoscape", "cynefin"];

const args = new Set(process.argv.slice(2));
const strict = args.has("--strict");

function bytesToMB(b) {
  return (b / MB).toFixed(2);
}

async function listChunks() {
  const entries = await readdir(rendererAssetsDir);
  return entries.filter((f) => f.endsWith(".js"));
}

async function findEntryChunk(chunks) {
   
   
   
  const candidates = chunks.filter((f) => /^index-.*\.js$/.test(f));
  if (candidates.length === 0) throw new Error("entry chunk not found");
  if (candidates.length === 1) return candidates[0];
  const sorted = await Promise.all(
    candidates.map(async (c) => ({
      name: c,
      mtime: (await stat(join(rendererAssetsDir, c))).mtimeMs,
    })),
  );
  sorted.sort((a, b) => b.mtime - a.mtime);
  return sorted[0].name;
}

async function extractStaticImports(chunkPath) {
   
   
   
   
   
  const src = await readFile(chunkPath, "utf8");
  const found = new Set();
  const reImport = /import\(["']([^"']+\.js)["']\)/g;
  const rePreload = /__vitePreload\(\(\)\s*=>\s*import\(["']([^"']+\.js)["']\)/g;
  let m;
  while ((m = reImport.exec(src))) found.add(m[1]);
  while ((m = rePreload.exec(src))) found.add(m[1]);
  return found;
}

async function extractIndexHtmlPreloads() {
   
  try {
    const html = await readFile(indexHtmlPath, "utf8");
    const found = new Set();
    const re = /<link[^>]*rel="modulepreload"[^>]*href="([^"]+)"/g;
    let m;
    while ((m = re.exec(html))) {
      const href = m[1];
       
      const filename = href.split("/").pop();
      if (filename) found.add(filename);
    }
    return found;
  } catch (err) {
    return new Set();
  }
}

const violations = [];
const warnings = [];

async function main() {
  let chunks;
  try {
    await stat(rendererAssetsDir);
    chunks = await listChunks();
  } catch (err) {
    console.error(`bundle-topology: cannot read ${rendererAssetsDir}`);
    console.error("  Run the renderer build first: moon run ninide:build");
    process.exit(2);
  }

   
  const sizes = new Map();
  let totalBytes = 0;
  for (const chunk of chunks) {
    const s = await stat(join(rendererAssetsDir, chunk));
    sizes.set(chunk, s.size);
    totalBytes += s.size;
  }

  const entryChunk = await findEntryChunk(chunks);
  const entrySize = sizes.get(entryChunk) ?? 0;
  const entryMB = entrySize / MB;

  console.log(`bundle-topology:`);
  console.log(`  chunks:    ${chunks.length}`);
  console.log(`  total:     ${bytesToMB(totalBytes)} MB`);
  console.log(`  entry:     ${entryChunk}  ${bytesToMB(entrySize)} MB`);
  console.log(`  budgets:`);
  console.log(`    entry <= ${BUDGETS.entryChunkMB} MB`);
  console.log(`    total <= ${BUDGETS.totalRendererMB} MB`);

   
  if (entryMB > BUDGETS.entryChunkMB) {
    violations.push(`entry chunk ${bytesToMB(entrySize)} MB > ${BUDGETS.entryChunkMB} MB budget`);
  } else {
    console.log(`  ✓ entry under budget`);
  }

   
  if (totalBytes / MB > BUDGETS.totalRendererMB) {
    violations.push(`total ${bytesToMB(totalBytes)} MB > ${BUDGETS.totalRendererMB} MB budget`);
  } else {
    console.log(`  ✓ total under budget`);
  }

   
   
   
   
   
   
   
   
   
   
  const indexHtmlPreloads = await extractIndexHtmlPreloads();
  const firstScreen = new Set([entryChunk]);
  for (const name of indexHtmlPreloads) if (sizes.has(name)) firstScreen.add(name);
  let firstScreenBytes = 0;
  for (const name of firstScreen) firstScreenBytes += sizes.get(name) ?? 0;
  const firstScreenMB = firstScreenBytes / MB;
  console.log(`  first-screen: ${bytesToMB(firstScreenBytes)} MB across ${firstScreen.size} chunks`);
  if (firstScreenMB > BUDGETS.firstScreenMB) {
    violations.push(
      `first-screen ${bytesToMB(firstScreenBytes)} MB > ${BUDGETS.firstScreenMB} MB budget`,
    );
  } else {
    console.log(`  ✓ first-screen under budget`);
  }

   
  const entryImports = await extractStaticImports(join(rendererAssetsDir, entryChunk));
  console.log(`  heavy chunks (should be split, lazy-loaded):`);

  for (const heavy of HEAVY_CHUNK_NAMES) {
     
    const match = chunks.find((c) => c.startsWith(`${heavy}-`) || c.startsWith(`${heavy}.`));
    if (!match) {
      warnings.push(`heavy chunk "${heavy}" not found (expected split to exist)`);
      continue;
    }
    const size = sizes.get(match) ?? 0;
    const sizeMB = size / MB;
    const inEntry = entryImports.has(match);
    const inHtmlPreload = indexHtmlPreloads.has(match);

    if (sizeMB < BUDGETS.heavyChunkMinMB) {
      warnings.push(`heavy chunk "${heavy}" only ${bytesToMB(size)} MB — check it's actually split`);
    }

    const flags = [];
    if (inEntry) flags.push("STATIC-IMPORT");
    if (inHtmlPreload) flags.push("MODULEPRELOAD");

    if (flags.length === 0) {
      console.log(`    ✓ ${match.padEnd(40)} ${bytesToMB(size).padStart(7)} MB  (lazy)`);
    } else {
      const v = `${match} ${bytesToMB(size)} MB — eagerly loaded via ${flags.join("+")}`;
      if (inEntry || (inHtmlPreload && strict)) {
        violations.push(v);
      } else {
        warnings.push(v);
      }
      console.log(`    ✗ ${match.padEnd(40)} ${bytesToMB(size).padStart(7)} MB  (${flags.join("+")})`);
    }
  }

   
  const top = [...sizes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  console.log(`  top 5 chunks:`);
  for (const [name, size] of top) {
    console.log(`    ${bytesToMB(size).padStart(7)} MB  ${name}`);
  }

   
  if (warnings.length > 0) {
    console.warn(`\n  ${warnings.length} warning(s):`);
    for (const w of warnings) console.warn(`    - ${w}`);
  }
  if (violations.length > 0) {
    console.error(`\n  ${violations.length} violation(s):`);
    for (const v of violations) console.error(`    - ${v}`);
    process.exit(1);
  }

  console.log(`\n  ✓ all budgets pass`);
}

main().catch((err) => {
  console.error("bundle-topology: unexpected error:", err);
  process.exit(2);
});