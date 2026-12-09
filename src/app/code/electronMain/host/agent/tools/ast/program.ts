/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, isAbsolute, join, resolve } from "node:path";
import type * as TS from "typescript";
import { beginDiagnosticSpan, endDiagnosticSpan } from "../../../../diagnostics/flightRecorder";

export type TsNamespace = typeof TS;

let cachedTs: TsNamespace | null = null;

export function loadTsCompiler(baseCwd: string): TsNamespace {
  if (cachedTs) return cachedTs;
  for (const anchor of [join(baseCwd, "package.json"), join(process.cwd(), "package.json")]) {
    try {
      const req = createRequire(anchor);
      const resolved = req("typescript") as TsNamespace;
      if (resolved && typeof resolved.createLanguageService === "function") {
        cachedTs = resolved;
        return resolved;
      }
    } catch {
      // Try next anchor
    }
  }
  throw new Error("TypeScript compiler package ('typescript') is not available in this environment.");
}

export interface WorkspaceTsContext {
  ts: TsNamespace;
  service: TS.LanguageService;
  program: TS.Program;
  configPath?: string;
  projectFileCount: number;
  partitionedByConfig: boolean;
  scopeLimited: boolean;
}

const DEFAULT_MAX_TS_PROGRAMS = 2;
const MAX_MONOLITHIC_TS_FILES = 15_000;
let maxCachedPrograms = DEFAULT_MAX_TS_PROGRAMS;
const cachedContexts = new Map<string, WorkspaceTsContext>();
let evictedProgramCount = 0;

export function setMaxTsProgramsForTest(limit: number): void {
  maxCachedPrograms = Math.max(1, Math.floor(limit));
}

export function resetTsProgramsCache(): void {
  for (const ctx of cachedContexts.values()) {
    try {
      ctx.service.dispose();
    } catch {
      // Ignore disposal errors
    }
  }
  cachedContexts.clear();
  maxCachedPrograms = DEFAULT_MAX_TS_PROGRAMS;
  evictedProgramCount = 0;
}

export function getTsProgramCacheStats(): {
  activePrograms: number;
  maxPrograms: number;
  evictedPrograms: number;
  cachedConfigKeys: string[];
} {
  return {
    activePrograms: cachedContexts.size,
    maxPrograms: maxCachedPrograms,
    evictedPrograms: evictedProgramCount,
    cachedConfigKeys: [...cachedContexts.keys()],
  };
}

function resolvePartitionedTsConfig(
  ts: TsNamespace,
  baseCwd: string,
  absEntry?: string,
): { configPath?: string; partitionedByConfig: boolean } {
  const searchFrom = absEntry ? dirname(absEntry) : baseCwd;
  const nearest = ts.findConfigFile(searchFrom, existsSync, "tsconfig.json");
  if (nearest) {
    // If root composite config has project references and absEntry is provided, pick referenced child config
    if (absEntry) {
      try {
        const raw = ts.readConfigFile(nearest, ts.sys.readFile);
        if (!raw.error) {
          const parsed = ts.parseJsonConfigFileContent(raw.config, ts.sys, dirname(nearest));
          if (parsed.projectReferences && parsed.projectReferences.length > 0 && parsed.fileNames.length === 0) {
            for (const ref of parsed.projectReferences) {
              const refCandidate = ref.path.endsWith(".json") ? ref.path : join(ref.path, "tsconfig.json");
              if (!existsSync(refCandidate)) continue;
              const childRaw = ts.readConfigFile(refCandidate, ts.sys.readFile);
              if (childRaw.error) continue;
              const childParsed = ts.parseJsonConfigFileContent(childRaw.config, ts.sys, dirname(refCandidate));
              if (childParsed.fileNames.some((f) => resolve(f) === absEntry)) {
                return { configPath: resolve(refCandidate), partitionedByConfig: true };
              }
            }
          }
        }
      } catch {
        // Fall through to nearest config
      }
    }
    return { configPath: resolve(nearest), partitionedByConfig: true };
  }
  const fallback = ts.findConfigFile(baseCwd, existsSync, "tsconfig.json");
  return {
    configPath: fallback ? resolve(fallback) : undefined,
    partitionedByConfig: Boolean(fallback),
  };
}

export function createWorkspaceTsContext(baseCwd: string, entryFile?: string): WorkspaceTsContext {
  const ts = loadTsCompiler(baseCwd);
  const absEntry = entryFile ? (isAbsolute(entryFile) ? resolve(entryFile) : resolve(baseCwd, entryFile)) : undefined;
  const { configPath, partitionedByConfig } = resolvePartitionedTsConfig(ts, baseCwd, absEntry);
  const cacheKey = configPath ?? resolve(baseCwd);

  const existing = cachedContexts.get(cacheKey);
  if (existing && (!absEntry || existing.program.getSourceFile(absEntry))) {
    // Refresh MRU order cleanly
    cachedContexts.delete(cacheKey);
    cachedContexts.set(cacheKey, existing);
    const refreshed = existing.service.getProgram();
    if (refreshed) existing.program = refreshed;
    return existing;
  }

  const spanId = beginDiagnosticSpan("ast.createWorkspaceTsContext", { detail: cacheKey });
  try {
    let fileNames: string[] = [];
    let projectFileCount = 0;
    let scopeLimited = false;
    let options: TS.CompilerOptions = {
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      allowJs: true,
      checkJs: false,
      jsx: ts.JsxEmit.ReactJSX,
      noEmit: true,
    };

    if (configPath) {
      const raw = ts.readConfigFile(configPath, ts.sys.readFile);
      if (!raw.error) {
        const parsed = ts.parseJsonConfigFileContent(raw.config, ts.sys, dirname(configPath));
        projectFileCount = parsed.fileNames.length;
        if (projectFileCount > MAX_MONOLITHIC_TS_FILES && absEntry) {
          // Giant unpartitioned tsconfig without Project References: scope explicitly to entryFile
          fileNames = [absEntry];
          scopeLimited = true;
        } else {
          fileNames = parsed.fileNames;
        }
        options = { ...parsed.options, noEmit: true };
      }
    }

    if (absEntry && !fileNames.some((f) => resolve(f) === absEntry)) {
      fileNames = [...fileNames, absEntry];
      projectFileCount = Math.max(projectFileCount, fileNames.length);
    }

    const host: TS.LanguageServiceHost = {
      getScriptFileNames: () => fileNames,
      getScriptVersion: (fileName) => {
        try {
          return String(Math.floor(statSync(fileName).mtimeMs));
        } catch {
          return "0";
        }
      },
      getScriptSnapshot: (fileName) => {
        if (!existsSync(fileName)) return undefined;
        try {
          if (!/\.d\.ts$/i.test(fileName) && statSync(fileName).size > 512_000) return undefined;
          return ts.ScriptSnapshot.fromString(readFileSync(fileName, "utf8"));
        } catch {
          return undefined;
        }
      },
      getCurrentDirectory: () => (configPath ? dirname(configPath) : baseCwd),
      getCompilationSettings: () => options,
      getDefaultLibFileName: (opts) => ts.getDefaultLibFilePath(opts),
      fileExists: ts.sys.fileExists,
      readFile: ts.sys.readFile,
      readDirectory: ts.sys.readDirectory,
      directoryExists: ts.sys.directoryExists,
      getDirectories: ts.sys.getDirectories,
    };

    const service = ts.createLanguageService(host, ts.createDocumentRegistry());
    const program = service.getProgram();
    if (!program) throw new Error("Failed to construct TypeScript program.");
    const ctx: WorkspaceTsContext = {
      ts,
      service,
      program,
      configPath,
      projectFileCount: projectFileCount || fileNames.length,
      partitionedByConfig,
      scopeLimited,
    };

    if (cachedContexts.has(cacheKey)) {
      const prev = cachedContexts.get(cacheKey);
      cachedContexts.delete(cacheKey);
      try {
        prev?.service.dispose();
      } catch {
        // Ignore disposal errors
      }
    }
    cachedContexts.set(cacheKey, ctx);
    while (cachedContexts.size > maxCachedPrograms) {
      const oldestKey = cachedContexts.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = cachedContexts.get(oldestKey);
      cachedContexts.delete(oldestKey);
      evictedProgramCount += 1;
      try {
        oldest?.service.dispose();
      } catch {
        // Ignore disposal errors
      }
    }

    endDiagnosticSpan(spanId, { warnThresholdMs: 1_500, category: "freeze" });
    return ctx;
  } catch (error) {
    endDiagnosticSpan(spanId, { error, category: "tool" });
    throw error;
  }
}

export function lineColToOffset(sourceFile: TS.SourceFile, line: number, column = 1): number {
  const zeroLine = Math.max(0, Math.min(line - 1, sourceFile.getLineStarts().length - 1));
  const zeroCol = Math.max(0, column - 1);
  return sourceFile.getPositionOfLineAndCharacter(zeroLine, zeroCol);
}

export function offsetToLineCol(sourceFile: TS.SourceFile, offset: number): { line: number; column: number } {
  const lc = sourceFile.getLineAndCharacterOfPosition(offset);
  return { line: lc.line + 1, column: lc.character + 1 };
}

export function findPositionForTarget(
  sourceFile: TS.SourceFile,
  opts: { line?: number; column?: number; symbol?: string },
): number {
  if (typeof opts.line === "number" && opts.line >= 1) {
    return lineColToOffset(sourceFile, opts.line, Math.max(1, opts.column ?? 1));
  }
  const symbol = opts.symbol?.trim();
  if (symbol) {
    const text = sourceFile.getFullText();
    const re = new RegExp(`\\b${symbol.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`);
    const m = re.exec(text);
    if (m) return m.index;
  }
  throw new Error("Provide valid 1-based 'line' (+ optional 'column') or 'symbol' present in file.");
}
