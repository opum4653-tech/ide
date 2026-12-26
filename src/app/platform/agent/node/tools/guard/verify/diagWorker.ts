/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Worker } from "node:worker_threads";

const WORKER_EVAL_SCRIPT = `
const { parentPort, workerData } = require("node:worker_threads");
const { existsSync, readFileSync, statSync } = require("node:fs");
const { createRequire } = require("node:module");
const { dirname, isAbsolute, join, resolve } = require("node:path");

function loadTs(baseCwd) {
  for (const anchor of [join(baseCwd, "package.json"), join(process.cwd(), "package.json")]) {
    try {
      const req = createRequire(anchor);
      const ts = req("typescript");
      if (ts && typeof ts.createLanguageService === "function") return ts;
    } catch {}
  }
  return null;
}

const { baseCwd } = workerData;
const ts = loadTs(baseCwd);
const cachedServices = new Map();
const docRegistry = ts ? ts.createDocumentRegistry() : null;

function runCheck(files) {
  if (!ts || !Array.isArray(files) || files.length === 0) {
    return [];
  }

  const out = [];
  for (const targetFile of files) {
    try {
      const absTarget = isAbsolute(targetFile) ? resolve(targetFile) : resolve(baseCwd, targetFile);
      const searchFrom = dirname(absTarget);
      const configPath = ts.findConfigFile(searchFrom, existsSync, "tsconfig.json") ??
        ts.findConfigFile(baseCwd, existsSync, "tsconfig.json");
      const key = configPath ? resolve(configPath) : resolve(baseCwd);

      let entry = cachedServices.get(key);
      if (!entry) {
        let fileNames = [];
        let options = {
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
            fileNames = parsed.fileNames.length > 1500 ? [absTarget] : parsed.fileNames;
            options = { ...parsed.options, noEmit: true };
          }
        }
        const host = {
          getScriptFileNames: () => entry.fileNames,
          getScriptVersion: (f) => {
            try { return String(statSync(f).mtimeMs); } catch { return "0"; }
          },
          getScriptSnapshot: (f) => {
            try { return existsSync(f) ? ts.ScriptSnapshot.fromString(readFileSync(f, "utf8")) : undefined; } catch { return undefined; }
          },
          getCurrentDirectory: () => baseCwd,
          getCompilationSettings: () => options,
          getDefaultLibFileName: (opts) => ts.getDefaultLibFilePath(opts),
          fileExists: ts.sys.fileExists,
          readFile: ts.sys.readFile,
          readDirectory: ts.sys.readDirectory,
          directoryExists: ts.sys.directoryExists,
          getDirectories: ts.sys.getDirectories,
        };
        entry = {
          fileNames,
          service: ts.createLanguageService(host, docRegistry),
        };
        cachedServices.set(key, entry);
      }

      if (!entry.fileNames.some((f) => resolve(f) === absTarget)) {
        entry.fileNames = [...entry.fileNames, absTarget];
      }

      const rawDiags = [
        ...entry.service.getSyntacticDiagnostics(absTarget),
        ...entry.service.getSemanticDiagnostics(absTarget),
      ].slice(0, 12);
      for (const d of rawDiags) {
        const lc = d.file && d.start !== undefined
          ? d.file.getLineAndCharacterOfPosition(d.start)
          : { line: -1, character: -1 };
        out.push(\`\${absTarget}:\${lc.line + 1}:\${lc.character + 1} TS\${d.code}: \${ts.flattenDiagnosticMessageText(d.messageText, " ")}\`);
      }
    } catch {}
  }

  return out;
}

if (parentPort) {
  parentPort.on("message", (msg) => {
    const id = msg && typeof msg.id === "number" ? msg.id : 0;
    const files = msg && Array.isArray(msg.files) ? msg.files : [];
    try {
      const lines = runCheck(files);
      parentPort.postMessage({ id, lines });
    } catch {
      parentPort.postMessage({ id, lines: [] });
    }
  });
}
`;

interface PendingDiagRequest {
  resolve: (lines: string[]) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface WarmDiagWorker {
  worker: Worker;
  pending: Map<number, PendingDiagRequest>;
}

const warmWorkers = new Map<string, WarmDiagWorker>();
let nextDiagRequestId = 1;

function teardownWarmWorker(key: string, entry: WarmDiagWorker): void {
  if (warmWorkers.get(key) === entry) {
    warmWorkers.delete(key);
  }
  for (const [, req] of entry.pending) {
    clearTimeout(req.timer);
    req.resolve([]);
  }
  entry.pending.clear();
  void entry.worker.terminate().catch(() => {});
}

function getOrCreateWarmWorker(baseCwd: string): WarmDiagWorker {
  const existing = warmWorkers.get(baseCwd);
  if (existing) {
    return existing;
  }

  const worker = new Worker(WORKER_EVAL_SCRIPT, {
    eval: true,
    workerData: { baseCwd },
  });
  worker.unref();

  const entry: WarmDiagWorker = {
    worker,
    pending: new Map(),
  };

  worker.on("message", (msg: { id?: unknown; lines?: unknown }) => {
    const id = typeof msg?.id === "number" ? msg.id : -1;
    const req = entry.pending.get(id);
    if (!req) return;
    entry.pending.delete(id);
    clearTimeout(req.timer);
    req.resolve(
      Array.isArray(msg?.lines)
        ? msg.lines.filter((l): l is string => typeof l === "string")
        : [],
    );
  });

  worker.on("error", () => {
    teardownWarmWorker(baseCwd, entry);
  });

  worker.on("exit", () => {
    teardownWarmWorker(baseCwd, entry);
  });

  warmWorkers.set(baseCwd, entry);
  return entry;
}

export function disposePostEditDiagWorkers(): void {
  for (const [key, entry] of warmWorkers) {
    teardownWarmWorker(key, entry);
  }
  warmWorkers.clear();
}

export function runPostEditDiagWorker(
  baseCwd: string,
  files: string[],
  timeoutMs = 4000,
): Promise<string[]> {
  if (files.length === 0) return Promise.resolve([]);

  return new Promise((resolve) => {
    let entry: WarmDiagWorker;
    try {
      entry = getOrCreateWarmWorker(baseCwd);
    } catch {
      resolve([]);
      return;
    }

    const id = nextDiagRequestId++;
    const timer = setTimeout(() => {
      if (!entry.pending.delete(id)) return;
      teardownWarmWorker(baseCwd, entry);
      resolve([]);
    }, timeoutMs);
    timer.unref?.();

    entry.pending.set(id, {
      resolve,
      timer,
    });

    try {
      entry.worker.postMessage({ id, files });
    } catch {
      if (entry.pending.delete(id)) {
        clearTimeout(timer);
        teardownWarmWorker(baseCwd, entry);
        resolve([]);
      }
    }
  });
}
