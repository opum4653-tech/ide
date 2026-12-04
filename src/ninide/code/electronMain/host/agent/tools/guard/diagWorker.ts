/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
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

(function run() {
  const { baseCwd, files } = workerData;
  const ts = loadTs(baseCwd);
  if (!ts) {
    parentPort.postMessage([]);
    return;
  }

  const out = [];
  const cachedServices = new Map();

  for (const targetFile of files) {
    try {
      const absTarget = isAbsolute(targetFile) ? resolve(targetFile) : resolve(baseCwd, targetFile);
      const searchFrom = dirname(absTarget);
      const configPath = ts.findConfigFile(searchFrom, existsSync, "tsconfig.json") ??
        ts.findConfigFile(baseCwd, existsSync, "tsconfig.json");
      const key = configPath ? resolve(configPath) : resolve(baseCwd);

      let service = cachedServices.get(key);
      if (!service) {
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
            fileNames = parsed.fileNames;
            options = { ...parsed.options, noEmit: true };
          }
        }
        if (!fileNames.some((f) => resolve(f) === absTarget)) {
          fileNames = [...fileNames, absTarget];
        }
        const host = {
          getScriptFileNames: () => fileNames,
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
        service = ts.createLanguageService(host, ts.createDocumentRegistry());
        cachedServices.set(key, service);
      }

      const rawDiags = [
        ...service.getSyntacticDiagnostics(absTarget),
        ...service.getSemanticDiagnostics(absTarget),
      ].slice(0, 12);
      for (const d of rawDiags) {
        const lc = d.file && d.start !== undefined
          ? d.file.getLineAndCharacterOfPosition(d.start)
          : { line: -1, character: -1 };
        out.push(\`\${absTarget}:\${lc.line + 1}:\${lc.character + 1} TS\${d.code}: \${ts.flattenDiagnosticMessageText(d.messageText, " ")}\`);
      }
    } catch {}
  }

  parentPort.postMessage(out);
})();
`;

export function runPostEditDiagWorker(
  baseCwd: string,
  files: string[],
  timeoutMs = 4000,
): Promise<string[]> {
  if (files.length === 0) return Promise.resolve([]);
  return new Promise((resolve) => {
    let settled = false;
    let worker: Worker | null = null;
    const finish = (lines: string[]) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (worker) {
        void worker.terminate().catch(() => {});
      }
      resolve(lines);
    };

    const timer = setTimeout(() => finish([]), timeoutMs);
    timer.unref?.();

    try {
      worker = new Worker(WORKER_EVAL_SCRIPT, {
        eval: true,
        workerData: { baseCwd, files },
      });
      worker.once("message", (lines) => {
        finish(Array.isArray(lines) ? lines.filter((l): l is string => typeof l === "string") : []);
      });
      worker.once("error", () => finish([]));
      worker.once("exit", () => finish([]));
    } catch {
      finish([]);
    }
  });
}
