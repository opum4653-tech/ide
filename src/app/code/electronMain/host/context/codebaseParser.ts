/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, extname, join } from "node:path";
import type ParserType from "web-tree-sitter";
import { getNativeIndexer } from "@app/agents/platform";
import type { CodebaseChunkInput, CodebaseEdgeInput, CodebaseEdgeKind } from "@app/storage";
import { computeTextEmbedding, getActiveEmbeddingProfile } from "./codebaseEmbeddings";
import { EXT_TO_GRAMMAR, type GrammarSpec } from "./treeSitterGrammars";

const FALLBACK_WINDOW_LINES = 55;
const FALLBACK_WINDOW_OVERLAP = 10;

export interface ParsedSymbolSummary {
  name: string;
  kind: string;
  line: number;
  endLine?: number;
  signature?: string;
}

export interface ParsedCodeFileResult {
  language: string;
  symbols: ParsedSymbolSummary[];
  chunks: CodebaseChunkInput[];
  edges: CodebaseEdgeInput[];
}

let tsModulePromise: Promise<{
  Parser: typeof ParserType;
  parser: ParserType;
} | null> | null = null;
const loadedLanguages = new Map<string, Promise<ParserType.Language | null>>();
let parseChain: Promise<unknown> = Promise.resolve();

function resolveTreeSitterCoreWasm(filename: string): string | null {
  try {
    const req = createRequire(import.meta.url);
    const entryDir = dirname(req.resolve("web-tree-sitter"));
    const candidate = join(entryDir, filename);
    if (existsSync(candidate)) return candidate;
  } catch {
    // Fallback below
  }
  const direct = join(process.cwd(), "node_modules", "web-tree-sitter", filename);
  return existsSync(direct) ? direct : null;
}

function resolveGrammarWasm(wasmName: string): string | null {
  try {
    const req = createRequire(import.meta.url);
    const outDir = join(dirname(req.resolve("tree-sitter-wasms/package.json")), "out");
    const candidate = join(outDir, wasmName);
    if (existsSync(candidate)) return candidate;
  } catch {
    // Fallback below
  }
  const direct = join(process.cwd(), "node_modules", "tree-sitter-wasms", "out", wasmName);
  return existsSync(direct) ? direct : null;
}

async function getTreeSitterRuntime() {
  if (!tsModulePromise) {
    tsModulePromise = (async () => {
      try {
        const mod = await import("web-tree-sitter");
        const ParserCtor = ((mod as unknown as { default?: typeof ParserType }).default ?? mod) as typeof ParserType;
        await ParserCtor.init({
          locateFile: (file: string) => resolveTreeSitterCoreWasm(file) ?? file,
        });
        const parser = new ParserCtor();
        return { Parser: ParserCtor, parser };
      } catch {
        return null;
      }
    })();
  }
  return tsModulePromise;
}

export async function getTreeSitterLanguage(wasmName: string): Promise<ParserType.Language | null> {
  const existing = loadedLanguages.get(wasmName);
  if (existing) return existing;
  const promise = (async () => {
    const rt = await getTreeSitterRuntime();
    if (!rt) return null;
    const wasmPath = resolveGrammarWasm(wasmName);
    if (!wasmPath) return null;
    try {
      return await rt.Parser.Language.load(wasmPath);
    } catch {
      return null;
    }
  })();
  loadedLanguages.set(wasmName, promise);
  return promise;
}

async function getLanguageGrammar(spec: GrammarSpec) {
  return getTreeSitterLanguage(spec.wasmName);
}

function enqueueParse<T>(work: () => Promise<T>): Promise<T> {
  const run = parseChain.then(work, work);
  parseChain = run.catch(() => undefined);
  return run;
}

export async function parseWithTreeSitterGrammar<T>(
  wasmName: string,
  source: string,
  visitor: (rootNode: ParserType.SyntaxNode) => T,
): Promise<T | null> {
  const lang = await getTreeSitterLanguage(wasmName);
  const rt = await getTreeSitterRuntime();
  if (!lang || !rt) return null;
  return enqueueParse(async () => {
    rt.parser.setLanguage(lang);
    const tree = rt.parser.parse(source);
    if (!tree) return null;
    try {
      return visitor(tree.rootNode);
    } finally {
      tree.delete();
    }
  });
}

function extractNodeSymbolName(node: {
  type: string;
  text: string;
  childForFieldName: (name: string) => { text: string; type: string; namedChildren?: Array<{ text: string; type: string }> } | null;
  namedChildren: Array<{ type: string; text: string; childForFieldName: (name: string) => { text: string } | null }>;
}): string | null {
  const byName = node.childForFieldName("name");
  if (byName?.text) return byName.text.trim();
  const declarator = node.childForFieldName("declarator");
  if (declarator?.text) {
    const ident = declarator.text.match(/^([A-Za-z_$][A-Za-z0-9_$]*)/)?.[1];
    if (ident) return ident;
  }
  if (node.type === "lexical_declaration") {
    const varDecl = node.namedChildren.find((c) => c.type === "variable_declarator");
    const varName = varDecl?.childForFieldName("name")?.text;
    if (varName) return varName.trim();
  }
  if (node.type === "type_declaration") {
    const spec = node.namedChildren.find((c) => c.type === "type_spec");
    const specName = spec?.childForFieldName("name")?.text;
    if (specName) return specName.trim();
  }
  if (node.type === "impl_item") {
    const typeNode = node.childForFieldName("type");
    if (typeNode?.text) return `impl ${typeNode.text.trim()}`;
  }
  return null;
}

function extractDomainEdgesFromLine(
  rootKey: string,
  relPath: string,
  lineText: string,
  lineNum: number,
  seen: Set<string>,
  edges: CodebaseEdgeInput[],
  enclosingSymbol?: string,
): void {
  const addEdge = (edgeKind: CodebaseEdgeKind, toTarget: string) => {
    const target = toTarget.trim().slice(0, 160);
    if (!target) return;
    const key = `${edgeKind}:${lineNum}:${target}`;
    if (seen.has(key)) return;
    seen.add(key);
    edges.push({
      edgeId: createHash("sha1").update(`${rootKey}:${relPath}:${key}`).digest("hex").slice(0, 20),
      fromFile: relPath,
      fromSymbol: enclosingSymbol ?? "",
      edgeKind,
      toTarget: target,
      line: lineNum,
    });
  };

  const routeRegex =
    /(?:app|router|route|r|http|fastify|Route)::(?:get|post|put|delete|patch|any)|(?:app|router|r|fastify)\.(?:get|post|put|delete|patch|use|HandleFunc|Handle)|@(?:app|router)\.(?:get|post|put|delete|patch)/gi;
  if (routeRegex.test(lineText)) {
    const pathMatch = lineText.match(/["'`](\/[a-zA-Z0-9_:/{}.*-]*)["'`]/);
    if (pathMatch?.[1]) {
      addEdge("api_route", pathMatch[1]);
    }
  }

  const sqlTableRe = /\b(?:CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?|ALTER\s+TABLE|INSERT\s+INTO|UPDATE|DELETE\s+FROM|FROM|JOIN)\s+`?([a-zA-Z_][a-zA-Z0-9_]*)`?/gi;
  for (const m of lineText.matchAll(sqlTableRe)) {
    const tbl = m[1];
    if (tbl && !/^(select|where|values|set|as|on|and|or|node|react|vitest)$/i.test(tbl)) {
      addEdge("db_table", tbl);
    }
  }
  const ormTableMatch =
    lineText.match(/(?:Schema::create|DB::table|sqliteTable|pgTable|mysqlTable)\(\s*["'`]([a-zA-Z_][a-zA-Z0-9_]*)["'`]/) ??
    lineText.match(/^\s*model\s+([A-Z][a-zA-Z0-9_]*)\s*\{/);
  if (ormTableMatch?.[1]) {
    addEdge("db_table", ormTableMatch[1]);
  }
}

export async function parseCodeFile(
  rootKey: string,
  relPath: string,
  content: string,
): Promise<ParsedCodeFileResult> {
  const ext = extname(relPath).toLowerCase();
  const spec = EXT_TO_GRAMMAR[ext];
  const language = spec?.language ?? (ext.slice(1) || "text");
  const lines = content.split(/\r?\n/);

  const symbols: ParsedSymbolSummary[] = [];
  const chunks: CodebaseChunkInput[] = [];
  const edges: CodebaseEdgeInput[] = [];
  const edgeSeen = new Set<string>();

  const pushEdge = (edgeKind: CodebaseEdgeKind, toTarget: string, line: number, fromSymbol = "") => {
    const clean = toTarget.trim().slice(0, 160);
    if (!clean) return;
    const dedup = `${edgeKind}:${line}:${clean}`;
    if (edgeSeen.has(dedup)) return;
    edgeSeen.add(dedup);
    edges.push({
      edgeId: createHash("sha1").update(`${rootKey}:${relPath}:${dedup}`).digest("hex").slice(0, 20),
      fromFile: relPath,
      fromSymbol,
      edgeKind,
      toTarget: clean,
      line,
    });
  };

  let parsedAstOk = false;
  const nativeAddon = getNativeIndexer();
  if (nativeAddon) {
    try {
      const nativeParsed = nativeAddon.parseFileSymbols(relPath, content);
      if (nativeParsed.astParsed) {
        parsedAstOk = true;
        for (const sym of nativeParsed.symbols) {
          symbols.push({
            name: sym.name,
            kind: sym.kind,
            line: sym.line,
            endLine: sym.endLine,
            signature: sym.signature,
          });
          const sliceText = lines.slice(sym.line - 1, Math.min(sym.endLine, sym.line + 85)).join("\n").slice(0, 2200);
          if (sliceText.trim() && sym.endLine - sym.line >= 1) {
            chunks.push({
              chunkId: createHash("sha1").update(`${rootKey}:${relPath}:${sym.line}:${sym.endLine}:${sym.name}`).digest("hex").slice(0, 20),
              startLine: sym.line,
              endLine: sym.endLine,
              symbolName: sym.name,
              chunkKind: sym.kind,
              content: sliceText,
              vector: computeTextEmbedding(`${relPath} ${sym.name}\n${sliceText}`),
            });
          }
        }
        for (const edge of nativeParsed.edges) {
          const kind = edge.edgeKind === "export" || edge.edgeKind === "call" ? edge.edgeKind : "import";
          pushEdge(kind, edge.toTarget, edge.line, edge.fromSymbol);
        }
      }
    } catch {
      parsedAstOk = false;
    }
  }

  if (!parsedAstOk && spec) {
    const lang = await getLanguageGrammar(spec);
    const rt = await getTreeSitterRuntime();
    if (lang && rt) {
      await enqueueParse(async () => {
        rt.parser.setLanguage(lang);
        const tree = rt.parser.parse(content);
        if (!tree) return;
        try {
          parsedAstOk = true;
          const root = tree.rootNode;
          const symbolNodes = root.descendantsOfType([...spec.symbolNodeTypes]);
          const occupiedRanges: Array<{ startLine: number; endLine: number; symbolName: string }> = [];

          for (const node of symbolNodes) {
            const name = extractNodeSymbolName(node);
            if (!name) continue;
            const startLine = node.startPosition.row + 1;
            const endLine = Math.max(startLine, node.endPosition.row + 1);
            symbols.push({
              name,
              kind: node.type.replace(/_declaration|_definition|_item$/, ""),
              line: startLine,
              endLine,
              signature: (lines[startLine - 1] ?? "").trim().slice(0, 140),
            });
            const sliceText = lines.slice(startLine - 1, Math.min(endLine, startLine + 85)).join("\n").slice(0, 2200);
            if (sliceText.trim() && endLine - startLine >= 1) {
              chunks.push({
                chunkId: createHash("sha1").update(`${rootKey}:${relPath}:${startLine}:${endLine}:${name}`).digest("hex").slice(0, 20),
                startLine,
                endLine,
                symbolName: name,
                chunkKind: node.type,
                content: sliceText,
                vector: computeTextEmbedding(`${relPath} ${name}\n${sliceText}`),
              });
              occupiedRanges.push({ startLine, endLine, symbolName: name });
            }
          }

          for (const imp of root.descendantsOfType([...spec.importNodeTypes])) {
            const line = imp.startPosition.row + 1;
            if (imp.type === "export_statement") {
              const exported = imp.text.match(/\b(?:function|class|const|type|interface|enum)\s+([A-Za-z_$][A-Za-z0-9_$]*)/)?.[1];
              if (exported) pushEdge("export", exported, line);
            }
            const srcMatch = imp.text.match(/["'`]([^"'`]+)["'`]/);
            const target = srcMatch?.[1] ?? imp.text.replace(/\s+/g, " ").slice(0, 120);
            pushEdge("import", target, line);
          }

          for (const call of root.descendantsOfType([...spec.callNodeTypes]).slice(0, 160)) {
            const line = call.startPosition.row + 1;
            const enclosing = occupiedRanges.find((r) => line >= r.startLine && line <= r.endLine)?.symbolName ?? "";
            const fnNode = call.childForFieldName("function") ?? call.namedChildren[0];
            const callName = fnNode?.text?.trim().split("(")[0]?.slice(0, 90);
            if (callName && callName.length >= 2) {
              pushEdge("call", callName, line, enclosing);
            }
          }
        } finally {
          tree.delete();
        }
      });
    }
  }

  for (let idx = 0; idx < lines.length; idx += 1) {
    extractDomainEdgesFromLine(rootKey, relPath, lines[idx] ?? "", idx + 1, edgeSeen, edges);
  }

  if (!parsedAstOk || chunks.length === 0) {
    for (let start = 0; start < lines.length; start += Math.max(1, FALLBACK_WINDOW_LINES - FALLBACK_WINDOW_OVERLAP)) {
      const slice = lines.slice(start, start + FALLBACK_WINDOW_LINES);
      const snippet = slice.join("\n").trimEnd().slice(0, 1800);
      if (!snippet.trim()) continue;
      const startLine = start + 1;
      const endLine = Math.min(lines.length, start + slice.length);
      chunks.push({
        chunkId: createHash("sha1").update(`${rootKey}:${relPath}:w:${startLine}:${endLine}`).digest("hex").slice(0, 20),
        startLine,
        endLine,
        symbolName: symbols.find((s) => s.line >= startLine && s.line <= endLine)?.name ?? "",
        chunkKind: parsedAstOk ? "file_window" : "text_window",
        content: snippet,
        vector: computeTextEmbedding(`${relPath}\n${snippet}`),
      });
      if (start + FALLBACK_WINDOW_LINES >= lines.length) break;
    }
  }

  const embProfile = getActiveEmbeddingProfile();
  const contentSha256 = createHash("sha256").update(content, "utf8").digest("hex");
  const stampChunkCompat = (chunk: CodebaseChunkInput): CodebaseChunkInput => ({
    ...chunk,
    contentSha256,
    embeddingModelId: embProfile.modelId,
    embeddingModelRevision: embProfile.modelRevision,
    embeddingDims: chunk.vector?.length ?? embProfile.dims,
    preprocessingFingerprint: embProfile.preprocessingFingerprint,
    chunkingVersion: embProfile.chunkingVersion,
    embeddingStatus: chunk.vector ? "embedded" : "pending",
  });

  return {
    language,
    symbols,
    chunks: chunks.map(stampChunkCompat),
    edges,
  };
}
