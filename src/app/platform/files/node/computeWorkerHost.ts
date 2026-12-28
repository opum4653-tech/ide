/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Worker } from "node:worker_threads";

export interface ComputeLanguageCount {
  name: string;
  count: number;
}

export interface ProjectWorkerScanInput {
  root: string;
  maxFiles?: number;
  maxDirs?: number;
  deadlineMs?: number;
}

export interface ProjectWorkerScanResult {
  root: string;
  projectName: string;
  fileCount: number;
  dirCount: number;
  truncated: boolean;
  languages: ComputeLanguageCount[];
  packageManager: string | null;
  stack: string[];
  entrypoints: string[];
  hasGitDir: boolean;
  durationMs: number;
}

export interface RepoMapWorkerInput {
  root: string;
  maxWalkFiles: number;
  maxFiles: number;
  deadlineMs: number;
  fast: boolean;
  tsAnchors: string[];
}

export interface WorkerSymbolEntry {
  file: string;
  name: string;
  kind: string;
  line: number;
  signature: string;
  rank: number;
}

export interface WorkerRepoMapFileSummary {
  file: string;
  rank: number;
  symbols: WorkerSymbolEntry[];
}

export interface RepoMapWorkerResult {
  files: WorkerRepoMapFileSummary[];
  summaryText: string;
}

const WORKER_SCRIPT = `
"use strict";
const { parentPort } = require("node:worker_threads");
const { promises: fs, existsSync } = require("node:fs");
const { createRequire } = require("node:module");
const { basename, extname, join, relative, resolve } = require("node:path");

const SKIP_DIRS = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  "target",
  ".next",
  ".nuxt",
  ".venv",
  "venv",
  "__pycache__",
  ".app-worktrees",
  ".turbo",
  "coverage",
  ".cache",
  "out",
  ".idea",
  ".vscode",
  ".svn",
  ".hg",
]);

const EXT_TO_LANG = new Map([
  [".ts", "TypeScript"],
  [".tsx", "TypeScript"],
  [".mts", "TypeScript"],
  [".cts", "TypeScript"],
  [".js", "JavaScript"],
  [".jsx", "JavaScript"],
  [".mjs", "JavaScript"],
  [".cjs", "JavaScript"],
  [".rs", "Rust"],
  [".py", "Python"],
  [".go", "Go"],
  [".c", "C/C++"],
  [".cc", "C/C++"],
  [".cpp", "C/C++"],
  [".cxx", "C/C++"],
  [".h", "C/C++"],
  [".hpp", "C/C++"],
  [".java", "Java"],
  [".cs", "C#"],
  [".css", "CSS"],
  [".scss", "CSS"],
  [".less", "CSS"],
  [".html", "HTML"],
  [".htm", "HTML"],
  [".json", "JSON"],
  [".md", "Markdown"],
  [".yaml", "YAML"],
  [".yml", "YAML"],
  [".toml", "TOML"],
  [".sql", "SQL"],
  [".sh", "Shell"],
  [".ps1", "Shell"],
]);

const SOURCE_EXTS = new Set([
  ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs",
  ".rs", ".py", ".go", ".c", ".cpp", ".h", ".hpp", ".java",
]);

const MAX_REPO_MAP_SYMBOL_OWNERS = 64;
const MAX_REPO_MAP_EDGE_CANDIDATES = 1000000;
const MAX_REPO_MAP_GRAPH_EDGES = 200000;

let cachedTs = null;
function tryLoadTs(anchors) {
  if (cachedTs) return cachedTs;
  for (const anchor of anchors || []) {
    try {
      const req = createRequire(anchor);
      const ts = req("typescript");
      if (ts && typeof ts.createSourceFile === "function") {
        cachedTs = ts;
        return ts;
      }
    } catch {
      // Try next anchor
    }
  }
  return null;
}

async function runScanProject(input) {
  const startedAt = Date.now();
  const root = resolve(input.root);
  const maxFiles = Math.max(100, Math.min(20000, input.maxFiles ?? 8000));
  const maxDirs = Math.max(50, Math.min(4000, input.maxDirs ?? 1200));
  const deadlineAt = startedAt + Math.max(300, input.deadlineMs ?? 4500);

  let fileCount = 0;
  let dirCount = 0;
  let truncated = false;
  const langCounts = new Map();
  const entrypoints = [];
  const rootFiles = new Set();

  const candidateEntryNames = new Set([
    "package.json", "tsconfig.json", "vite.config.ts", "electron.vite.config.ts",
    "next.config.ts", "next.config.mjs", "Cargo.toml", "pyproject.toml",
    "go.mod", "Dockerfile", "README.md",
  ]);

  const queue = [root];
  let head = 0;
  while (head < queue.length) {
    if (fileCount >= maxFiles || dirCount >= maxDirs || Date.now() > deadlineAt) {
      truncated = true;
      break;
    }
    const dir = queue[head++];
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (fileCount >= maxFiles || dirCount >= maxDirs) {
        truncated = true;
        break;
      }
      const name = entry.name;
      if (dir === root) {
        rootFiles.add(name);
        if (candidateEntryNames.has(name)) {
          entrypoints.push(name);
        }
      }
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(name) && !name.startsWith(".")) {
          dirCount += 1;
          queue.push(join(dir, name));
        }
        continue;
      }
      if (!entry.isFile()) continue;
      fileCount += 1;
      const ext = extname(name).toLowerCase();
      const lang = EXT_TO_LANG.get(ext);
      if (lang) {
        langCounts.set(lang, (langCounts.get(lang) || 0) + 1);
      }
      if (dir !== root && entrypoints.length < 16) {
        if (/^(main|index|app)\\.(ts|tsx|js|jsx|py|go|rs)$/i.test(name)) {
          const rel = relative(root, join(dir, name)).replace(/\\\\/g, "/");
          if (rel.split("/").length <= 3) entrypoints.push(rel);
        }
      }
    }
  }

  let projectName = basename(root) || root;
  const stack = new Set();
  let packageManager = null;

  if (rootFiles.has("pnpm-lock.yaml")) packageManager = "pnpm";
  else if (rootFiles.has("yarn.lock")) packageManager = "yarn";
  else if (rootFiles.has("bun.lockb") || rootFiles.has("bun.lock")) packageManager = "bun";
  else if (rootFiles.has("package-lock.json")) packageManager = "npm";
  else if (rootFiles.has("Cargo.lock")) packageManager = "cargo";
  else if (rootFiles.has("uv.lock")) packageManager = "uv";
  else if (rootFiles.has("go.sum")) packageManager = "go";

  if (rootFiles.has("package.json")) {
    try {
      const raw = await fs.readFile(join(root, "package.json"), "utf8");
      const pkg = JSON.parse(raw);
      if (typeof pkg.name === "string" && pkg.name.trim()) {
        projectName = pkg.name.trim();
      }
      const deps = Object.assign({}, pkg.dependencies || {}, pkg.devDependencies || {});
      if ("electron" in deps || "electron-vite" in deps) stack.add("Electron");
      if ("react" in deps) stack.add("React");
      if ("next" in deps) stack.add("Next.js");
      if ("vue" in deps) stack.add("Vue");
      if ("svelte" in deps) stack.add("Svelte");
      if ("vite" in deps) stack.add("Vite");
      if ("typescript" in deps || rootFiles.has("tsconfig.json")) stack.add("TypeScript");
      if ("vitest" in deps) stack.add("Vitest");
      if ("tailwindcss" in deps) stack.add("Tailwind");
      if ("express" in deps || "fastify" in deps) stack.add("Node API");
      if (!packageManager) packageManager = "npm";
    } catch {
      // Ignore malformed package.json
    }
  }

  if (rootFiles.has("Cargo.toml")) {
    stack.add("Rust");
    if (!packageManager) packageManager = "cargo";
    try {
      const cargo = await fs.readFile(join(root, "Cargo.toml"), "utf8");
      const m = cargo.match(/^name\\s*=\\s*["']([^"']+)["']/m);
      if (m && m[1] && !rootFiles.has("package.json")) projectName = m[1];
    } catch {}
  }

  if (rootFiles.has("pyproject.toml") || rootFiles.has("requirements.txt")) {
    stack.add("Python");
    if (!packageManager) packageManager = "pip";
  }

  if (rootFiles.has("go.mod")) {
    stack.add("Go");
    if (!packageManager) packageManager = "go";
  }

  if (rootFiles.has("Dockerfile")) stack.add("Docker");

  const languages = Array.from(langCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([name, count]) => ({ name, count }));

  for (const lang of languages.slice(0, 2)) {
    stack.add(lang.name);
  }

  return {
    root,
    projectName,
    fileCount,
    dirCount,
    truncated,
    languages,
    packageManager,
    stack: Array.from(stack).slice(0, 6),
    entrypoints: entrypoints.slice(0, 10),
    hasGitDir: rootFiles.has(".git") || existsSync(join(root, ".git")),
    durationMs: Date.now() - startedAt,
  };
}

function extractSymbolsWithTsAst(relFile, content, ts) {
  if (!ts) return null;
  const ext = extname(relFile).toLowerCase();
  if (![".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"].includes(ext)) return null;
  try {
    const sf = ts.createSourceFile(relFile, content, ts.ScriptTarget.ESNext, true);
    const out = [];
    const visit = (node) => {
      if (out.length >= 50) return;
      const nameNode = node.name;
      const symName = nameNode && ts.isIdentifier(nameNode) ? nameNode.text : undefined;
      let kind = "";
      if (ts.isFunctionDeclaration(node)) kind = "function";
      else if (ts.isClassDeclaration(node)) kind = "class";
      else if (ts.isInterfaceDeclaration(node)) kind = "interface";
      else if (ts.isTypeAliasDeclaration(node)) kind = "type";
      else if (ts.isEnumDeclaration(node)) kind = "enum";
      else if (ts.isMethodDeclaration(node)) kind = "method";
      if (kind && symName) {
        const start = node.getStart(sf);
        const lc = sf.getLineAndCharacterOfPosition(start);
        out.push({
          file: relFile,
          kind,
          name: symName,
          line: lc.line + 1,
          signature: content.slice(start, Math.min(node.getEnd(), start + 120)).split(/\\r?\\n/)[0].trim(),
        });
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
    return out;
  } catch {
    return null;
  }
}

function extractSymbolsFromContent(relFile, content, ts) {
  const astSymbols = ts ? extractSymbolsWithTsAst(relFile, content, ts) : null;
  if (astSymbols) return astSymbols;

  const ext = extname(relFile).toLowerCase();
  const lines = content.split(/\\r?\\n/);
  const out = [];

  let re;
  if (ext === ".rs") {
    re = /^[ \\t]*(?:pub(?:\\([^)]*\\))?[ \\t]+)?(?:async[ \\t]+)?(fn|struct|enum|trait|impl|mod|type)[ \\t]+([A-Za-z_][A-Za-z0-9_]*)/;
  } else if (ext === ".py") {
    re = /^[ \\t]*(?:async[ \\t]+)?(def|class)[ \\t]+([A-Za-z_][A-Za-z0-9_]*)/;
  } else if (ext === ".go") {
    re = /^[ \\t]*(func|type)[ \\t]+(?:\\([^)]*\\)[ \\t]+)?([A-Za-z_][A-Za-z0-9_]*)/;
  } else {
    re = /^[ \\t]*(?:export[ \\t]+)?(?:default[ \\t]+)?(?:async[ \\t]+)?(function|class|interface|type|const|enum)[ \\t]+([A-Za-z_$][A-Za-z0-9_$]*)/;
  }

  for (let i = 0; i < lines.length; i += 1) {
    const match = re.exec(lines[i]);
    if (!match) continue;
    const kind = match[1];
    const name = match[2];
    if (!name || name.length < 2) continue;
    out.push({
      file: relFile,
      kind,
      name,
      line: i + 1,
      signature: lines[i].trim().slice(0, 120),
    });
    if (out.length >= 40) break;
  }
  return out;
}

async function walkSourceFiles(root, maxFiles, deadlineAt) {
  const files = [];
  const queue = [root];
  let head = 0;
  while (head < queue.length && files.length < maxFiles && Date.now() <= deadlineAt) {
    const dir = queue[head++];
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (files.length >= maxFiles) break;
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name) && !entry.name.startsWith(".")) {
          queue.push(join(dir, entry.name));
        }
        continue;
      }
      if (!entry.isFile()) continue;
      if (SOURCE_EXTS.has(extname(entry.name).toLowerCase())) {
        files.push(join(dir, entry.name));
      }
    }
  }
  return files;
}

function computePageRank(edgeSets, iterations, damping, deadlineAt) {
  const n = edgeSets.length;
  if (n === 0) return [];
  let ranks = new Array(n).fill(1 / n);
  for (let iter = 0; iter < iterations; iter += 1) {
    if (Date.now() > deadlineAt) break;
    const next = new Array(n).fill((1 - damping) / n);
    let danglingMass = 0;
    for (let i = 0; i < n; i += 1) {
      if ((i & 31) === 0 && Date.now() > deadlineAt) return ranks;
      const deg = edgeSets[i].size;
      if (deg === 0) {
        danglingMass += ranks[i];
      } else {
        const share = (damping * ranks[i]) / deg;
        for (const dst of edgeSets[i]) {
          next[dst] += share;
        }
      }
    }
    if (danglingMass > 0) {
      const danglingShare = (damping * danglingMass) / n;
      for (let i = 0; i < n; i += 1) {
        next[i] += danglingShare;
      }
    }
    ranks = next;
  }
  return ranks;
}

async function runBuildRepoMap(input) {
  const root = resolve(input.root);
  const deadlineAt = Date.now() + Math.max(300, input.deadlineMs ?? 3500);
  const ts = !input.fast ? tryLoadTs(input.tsAnchors) : null;
  const paths = await walkSourceFiles(root, input.maxWalkFiles, deadlineAt);
  const parsed = [];

  const BATCH_SIZE = 24;
  for (let offset = 0; offset < paths.length; offset += BATCH_SIZE) {
    if (Date.now() > deadlineAt) break;
    const batch = paths.slice(offset, offset + BATCH_SIZE);
    const items = await Promise.all(
      batch.map(async (absPath) => {
        try {
          const info = await fs.stat(absPath);
          if (info.size > 160000) return null;
          const content = await fs.readFile(absPath, "utf8");
          const relPath = relative(root, absPath).replace(/\\\\/g, "/");
          return { relPath, content };
        } catch {
          return null;
        }
      }),
    );
    for (const item of items) {
      if (!item) continue;
      if (Date.now() > deadlineAt) break;
      parsed.push({
        relPath: item.relPath,
        content: item.content,
        rawSymbols: extractSymbolsFromContent(item.relPath, item.content, ts),
      });
    }
  }

  const symbolOwners = new Map();
  for (let i = 0; i < parsed.length; i += 1) {
    for (const sym of parsed[i].rawSymbols) {
      if (sym.name.length < 4) continue;
      const owners = symbolOwners.get(sym.name) || [];
      owners.push(i);
      symbolOwners.set(sym.name, owners);
    }
  }

  const edges = parsed.map(() => new Set());
  let edgeCandidates = 0;
  let graphEdgeCount = 0;
  sourceFiles:
  for (let src = 0; src < parsed.length; src += 1) {
    if (Date.now() > deadlineAt) break;
    const tokens = parsed[src].content.match(/\\b[A-Za-z_$][A-Za-z0-9_$]{3,}\\b/g);
    if (!tokens) continue;
    const seen = new Set(tokens);
    for (const token of seen) {
      if ((edgeCandidates & 1023) === 0 && Date.now() > deadlineAt) break sourceFiles;
      const owners = symbolOwners.get(token);
      // High-fanout names are too common to provide useful dependency edges.
      if (!owners || owners.length > MAX_REPO_MAP_SYMBOL_OWNERS) continue;
      for (const dst of owners) {
        edgeCandidates += 1;
        if (
          edgeCandidates > MAX_REPO_MAP_EDGE_CANDIDATES ||
          graphEdgeCount >= MAX_REPO_MAP_GRAPH_EDGES ||
          ((edgeCandidates & 1023) === 0 && Date.now() > deadlineAt)
        ) {
          break sourceFiles;
        }
        if (src !== dst && !edges[src].has(dst)) {
          edges[src].add(dst);
          graphEdgeCount += 1;
        }
      }
    }
  }

  const ranks = computePageRank(edges, 12, 0.85, deadlineAt);
  const scored = parsed
    .map((entry, idx) => {
      const rank = ranks[idx] ?? 0;
      return {
        file: entry.relPath,
        rank,
        symbols: entry.rawSymbols.map((s) => Object.assign({}, s, { rank })),
      };
    })
    .sort((a, b) => b.rank - a.rank);

  const top = scored.slice(0, Math.max(1, input.maxFiles));
  const summaryLines = [];
  for (const f of top) {
    summaryLines.push(f.file + " (rank: " + (f.rank * 100).toFixed(2) + ")");
    for (const s of f.symbols.slice(0, 10)) {
      summaryLines.push("  L" + s.line + ": " + s.kind + " " + s.name);
    }
  }
  return { files: top, summaryText: summaryLines.join("\\n") };
}

parentPort.on("message", async (msg) => {
  const { id, task, payload } = msg;
  try {
    let result;
    if (task === "scanProject") {
      result = await runScanProject(payload);
    } else if (task === "buildRepoMap") {
      result = await runBuildRepoMap(payload);
    } else {
      throw new Error("Unknown compute task: " + String(task));
    }
    parentPort.postMessage({ id, ok: true, result });
  } catch (err) {
    parentPort.postMessage({
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});
`;

interface PendingTask {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

const IDLE_TIMEOUT_MS = 120_000;
let workerInstance: Worker | null = null;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let nextRequestId = 1;
const pendingTasks = new Map<number, PendingTask>();

function clearIdleTimer(): void {
  if (idleTimer) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
}

function scheduleIdleShutdown(): void {
  clearIdleTimer();
  if (pendingTasks.size > 0 || !workerInstance) return;
  idleTimer = setTimeout(() => {
    idleTimer = null;
    if (pendingTasks.size === 0) {
      void terminateComputeWorker();
    }
  }, IDLE_TIMEOUT_MS);
  idleTimer.unref?.();
}

function failAllPending(reason: Error): void {
  for (const [id, task] of pendingTasks.entries()) {
    clearTimeout(task.timer);
    pendingTasks.delete(id);
    task.reject(reason);
  }
}

function getOrSpawnWorker(): Worker {
  clearIdleTimer();
  if (workerInstance) {
    workerInstance.ref?.();
    return workerInstance;
  }
  const worker = new Worker(WORKER_SCRIPT, { eval: true });
  worker.on("message", (msg: { id: number; ok: boolean; result?: unknown; error?: string }) => {
    const task = pendingTasks.get(msg.id);
    if (!task) return;
    pendingTasks.delete(msg.id);
    clearTimeout(task.timer);
    if (pendingTasks.size === 0) {
      worker.unref?.();
      scheduleIdleShutdown();
    }
    if (msg.ok) {
      task.resolve(msg.result);
    } else {
      task.reject(new Error(msg.error || "Compute worker task failed"));
    }
  });
  worker.on("error", (err) => {
    const failure = err instanceof Error ? err : new Error(String(err));
    if (workerInstance === worker) workerInstance = null;
    failAllPending(failure);
  });
  worker.on("exit", (code) => {
    if (workerInstance === worker) workerInstance = null;
    if (pendingTasks.size > 0) {
      failAllPending(new Error(`Compute worker exited prematurely (code=${code})`));
    }
  });
  workerInstance = worker;
  return worker;
}

function runWorkerTask<T>(task: "scanProject" | "buildRepoMap", payload: unknown, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolvePromise, rejectPromise) => {
    let worker: Worker;
    try {
      worker = getOrSpawnWorker();
    } catch (err) {
      rejectPromise(err instanceof Error ? err : new Error(String(err)));
      return;
    }
    const id = nextRequestId++;
    const timer = setTimeout(() => {
      pendingTasks.delete(id);
      if (pendingTasks.size === 0) {
        worker.unref?.();
        scheduleIdleShutdown();
      }
      rejectPromise(new Error(`Compute worker task '${task}' timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    timer.unref?.();

    pendingTasks.set(id, {
      resolve: resolvePromise as (value: unknown) => void,
      reject: rejectPromise,
      timer,
    });
    try {
      worker.postMessage({ id, task, payload });
    } catch (err) {
      clearTimeout(timer);
      pendingTasks.delete(id);
      rejectPromise(err instanceof Error ? err : new Error(String(err)));
    }
  });
}

export function scanProjectInWorker(input: ProjectWorkerScanInput): Promise<ProjectWorkerScanResult> {
  const timeoutMs = Math.max(1500, (input.deadlineMs ?? 4500) + 1500);
  return runWorkerTask<ProjectWorkerScanResult>("scanProject", input, timeoutMs);
}

export function buildRepoMapInWorker(input: RepoMapWorkerInput): Promise<RepoMapWorkerResult> {
  const timeoutMs = Math.max(1500, input.deadlineMs + 1500);
  return runWorkerTask<RepoMapWorkerResult>("buildRepoMap", input, timeoutMs);
}

export async function terminateComputeWorker(): Promise<void> {
  clearIdleTimer();
  const active = workerInstance;
  workerInstance = null;
  if (active) {
    failAllPending(new Error("Compute worker terminated"));
    await active.terminate();
  }
}
