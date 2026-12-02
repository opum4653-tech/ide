/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { promises as fs } from "node:fs";
import { extname, isAbsolute, join, relative, resolve } from "node:path";

import { wrapIpcHandler } from "./wrap";
import { optionalFiniteInteger, optionalString, recordValue, requiredString } from "./validation";

export interface SymbolEntry {
  file: string;
  name: string;
  kind: string;
  line: number;
  signature: string;
  rank: number;
}

export interface RepoMapFileSummary {
  file: string;
  rank: number;
  symbols: SymbolEntry[];
}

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
  ".ninide-worktrees",
]);

const SOURCE_EXTS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".rs",
  ".py",
  ".go",
  ".c",
  ".cpp",
  ".h",
  ".hpp",
  ".java",
]);

import { loadTsCompiler } from "../host/extensions/ast/program";

function extractSymbolsWithTsAst(relFile: string, content: string): Omit<SymbolEntry, "rank">[] | null {
  const ext = extname(relFile).toLowerCase();
  if (![".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"].includes(ext)) return null;
  try {
    const ts = loadTsCompiler(process.cwd());
    const sf = ts.createSourceFile(relFile, content, ts.ScriptTarget.ESNext, true);
    const out: Omit<SymbolEntry, "rank">[] = [];
    const visit = (node: import("typescript").Node): void => {
      if (out.length >= 50) return;
      const nameNode = (node as { name?: import("typescript").Node }).name;
      const symName = nameNode && ts.isIdentifier(nameNode) ? nameNode.text : undefined;
      let kind = "";
      if (ts.isFunctionDeclaration(node)) kind = "function";
      else if (ts.isClassDeclaration(node)) kind = "class";
      else if (ts.isInterfaceDeclaration(node)) kind = "interface";
      else if (ts.isTypeAliasDeclaration(node)) kind = "type";
      else if (ts.isEnumDeclaration(node)) kind = "enum";
      else if (ts.isMethodDeclaration(node)) kind = "method";
      if (kind && symName) {
        const lc = sf.getLineAndCharacterOfPosition(node.getStart(sf));
        out.push({
          file: relFile,
          kind,
          name: symName,
          line: lc.line + 1,
          signature: content.slice(node.getStart(sf), Math.min(node.getEnd(), node.getStart(sf) + 120)).split(/\r?\n/)[0]!.trim(),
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

function extractSymbolsFromContent(relFile: string, content: string): Omit<SymbolEntry, "rank">[] {
  const astSymbols = extractSymbolsWithTsAst(relFile, content);
  if (astSymbols) return astSymbols;
  const ext = extname(relFile).toLowerCase();
  const lines = content.split(/\r?\n/);
  const out: Omit<SymbolEntry, "rank">[] = [];

  let re: RegExp;
  if (ext === ".rs") {
    re = /^[ \t]*(?:pub(?:\([^)]*\))?[ \t]+)?(?:async[ \t]+)?(fn|struct|enum|trait|impl|mod|type)[ \t]+([A-Za-z_][A-Za-z0-9_]*)/;
  } else if (ext === ".py") {
    re = /^[ \t]*(?:async[ \t]+)?(def|class)[ \t]+([A-Za-z_][A-Za-z0-9_]*)/;
  } else if (ext === ".go") {
    re = /^[ \t]*(func|type)[ \t]+(?:\([^)]*\)[ \t]+)?([A-Za-z_][A-Za-z0-9_]*)/;
  } else {
    re = /^[ \t]*(?:export[ \t]+)?(?:default[ \t]+)?(?:async[ \t]+)?(function|class|interface|type|const|enum)[ \t]+([A-Za-z_$][A-Za-z0-9_$]*)/;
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

async function walkSourceFiles(root: string, maxFiles = 350): Promise<string[]> {
  const files: string[] = [];
  const queue: string[] = [root];

  while (queue.length > 0 && files.length < maxFiles) {
    const dir = queue.shift()!;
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

function computePageRank(edgeSets: Set<number>[], iterations = 12, damping = 0.85): number[] {
  const n = edgeSets.length;
  if (n === 0) return [];
  let ranks = new Array<number>(n).fill(1 / n);

  for (let iter = 0; iter < iterations; iter += 1) {
    const next = new Array<number>(n).fill((1 - damping) / n);
    let danglingMass = 0;
    for (let i = 0; i < n; i += 1) {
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

export async function buildWorkspaceRepoMap(
  rawCwd: string,
  maxFiles = 40,
): Promise<{ files: RepoMapFileSummary[]; summaryText: string }> {
  const root = resolve(rawCwd);
  const paths = await walkSourceFiles(root, 1500);

  const parsed: Array<{
    relPath: string;
    content: string;
    rawSymbols: Omit<SymbolEntry, "rank">[];
  }> = [];

  for (const absPath of paths) {
    try {
      const info = await fs.stat(absPath);
      if (info.size > 200_000) continue;
      const content = await fs.readFile(absPath, "utf8");
      const relPath = relative(root, absPath).replace(/\\/g, "/");
      parsed.push({
        relPath,
        content,
        rawSymbols: extractSymbolsFromContent(relPath, content),
      });
    } catch {
      continue;
    }
  }

  const symbolOwners = new Map<string, number[]>();
  for (let i = 0; i < parsed.length; i += 1) {
    for (const sym of parsed[i].rawSymbols) {
      if (sym.name.length < 4) continue;
      const owners = symbolOwners.get(sym.name) ?? [];
      owners.push(i);
      symbolOwners.set(sym.name, owners);
    }
  }

  const edges: Set<number>[] = parsed.map(() => new Set<number>());
  for (let src = 0; src < parsed.length; src += 1) {
    const tokens = parsed[src].content.match(/\b[A-Za-z_$][A-Za-z0-9_$]{3,}\b/g);
    if (!tokens) continue;
    const seen = new Set(tokens);
    for (const token of seen) {
      const owners = symbolOwners.get(token);
      if (!owners) continue;
      for (const dst of owners) {
        if (src !== dst) edges[src].add(dst);
      }
    }
  }

  const ranks = computePageRank(edges);
  const scored: RepoMapFileSummary[] = parsed
    .map((entry, idx) => {
      const rank = ranks[idx] ?? 0;
      return {
        file: entry.relPath,
        rank,
        symbols: entry.rawSymbols.map((s) => ({ ...s, rank })),
      };
    })
    .sort((a, b) => b.rank - a.rank);

  const top = scored.slice(0, Math.max(1, maxFiles));
  const summaryLines: string[] = [];
  for (const f of top) {
    summaryLines.push(`${f.file} (rank: ${(f.rank * 100).toFixed(2)})`);
    for (const s of f.symbols.slice(0, 10)) {
      summaryLines.push(`  L${s.line}: ${s.kind} ${s.name}`);
    }
  }
  return { files: top, summaryText: summaryLines.join("\n") };
}

export async function queryWorkspaceSymbols(
  cwd: string,
  query = "",
  limit = 100,
): Promise<SymbolEntry[]> {
  const { files } = await buildWorkspaceRepoMap(cwd, 1500);
  const q = query.trim().toLowerCase();
  const out: SymbolEntry[] = [];
  for (const f of files) {
    for (const s of f.symbols) {
      if (!q || s.name.toLowerCase().includes(q) || s.file.toLowerCase().includes(q)) {
        out.push(s);
        if (out.length >= limit) return out;
      }
    }
  }
  return out;
}

export function registerRepoMapIpc(options: {
  getTrustedRoot: () => string | null;
  isTrustedCwd: (cwd: string) => Promise<boolean>;
}): void {
  const assertTrusted = async (cwd: string) => {
    if (!isAbsolute(cwd)) throw new Error("repomap: cwd must be an absolute path");
    const root = options.getTrustedRoot();
    const contained = root
      ? (() => {
          const rel = relative(root, cwd);
          return !rel.startsWith("..") && !isAbsolute(rel);
        })()
      : false;
    if (!contained && !(await options.isTrustedCwd(cwd))) {
      throw new Error(`repomap: cwd is not a trusted workspace: ${cwd}`);
    }
  };

  wrapIpcHandler("repomap:summary", async (_e, args: unknown) => {
    const input = recordValue(args ?? {}, "repomap:summary payload");
    const cwd = requiredString(input.cwd, "cwd");
    const maxFiles = optionalFiniteInteger(input.maxFiles, "maxFiles", 40, 1, 200);
    await assertTrusted(cwd);
    return buildWorkspaceRepoMap(cwd, maxFiles);
  });

  wrapIpcHandler("repomap:symbols", async (_e, args: unknown) => {
    const input = recordValue(args ?? {}, "repomap:symbols payload");
    const cwd = requiredString(input.cwd, "cwd");
    const query = optionalString(input.query, "query") ?? "";
    const limit = optionalFiniteInteger(input.limit, "limit", 120, 1, 400);
    await assertTrusted(cwd);
    return { symbols: await queryWorkspaceSymbols(cwd, query, limit) };
  });
}
