/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, appendFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, dirname } from "node:path";

interface ElectronCrashReporter {
  start(options: { uploadToServer: boolean; submitURL?: string; ignoreSystemCrashHandler?: boolean }): void;
}

function resolveElectronCrashReporter(): {
  crashReporter?: ElectronCrashReporter;
  app?: { setPath?: (name: string, dir: string) => void };
} {
  try {
    const req = createRequire(import.meta.url);
    return (req("electron") as {
      crashReporter?: ElectronCrashReporter;
      app?: { setPath?: (name: string, dir: string) => void };
    } | undefined) ?? {};
  } catch {
    return {};
  }
}

export interface CrashReportLike {
  start(options: { uploadToServer: boolean; crashpadDir: string; submitURL?: string }): void;
  getLastCrashReport(): Electron.CrashReport | null;
  getUploadedReports(): Electron.CrashReport[];
}

let started = false;
let activeCrashpadDir: string | null = null;

export interface CrashpadOptions {
  dataDir: string;
  crashReport?: CrashReportLike;
   
  crashpadDir?: string;
}

function pruneCrashpadDir(crashpadDir: string): void {
  try {
    const jsonlPath = join(crashpadDir, "renderer-crashes.jsonl");
    if (existsSync(jsonlPath)) {
      const lines = readFileSync(jsonlPath, "utf8").split("\n").filter((line) => line.trim().length > 0);
      if (lines.length > 200) {
        writeFileSync(jsonlPath, `${lines.slice(-200).join("\n")}\n`);
      }
    }
    const dumps = readdirSync(crashpadDir)
      .filter((name) => /^renderer-.*\.json$/.test(name))
      .map((name) => {
        const full = join(crashpadDir, name);
        try { return { full, mtime: statSync(full).mtimeMs }; } catch { return null; }
      })
      .filter((entry): entry is { full: string; mtime: number } => entry !== null)
      .sort((a, b) => b.mtime - a.mtime);
    for (const stale of dumps.slice(100)) {
      try { rmSync(stale.full, { force: true }); } catch {   }
    }
  } catch {
     
  }
}

export function startCrashpad(opts: CrashpadOptions): { crashpadDir: string } {
  if (started) {
    return { crashpadDir: activeCrashpadDir ?? opts.crashpadDir ?? join(opts.dataDir, "crash-dumps") };
  }
  const crashpadDir = opts.crashpadDir ?? join(opts.dataDir, "crash-dumps");

  try {
    if (!existsSync(crashpadDir)) mkdirSync(crashpadDir, { recursive: true });

    pruneCrashpadDir(crashpadDir);
  } catch (error) {
    // eslint-disable-next-line no-console
    console.warn("[crashpad] directory unavailable; crash capture disabled:", error);
    started = true;
    activeCrashpadDir = crashpadDir;
    return { crashpadDir };
  }
   
  if (opts.crashReport && typeof opts.crashReport.start === "function") {
    try {
      opts.crashReport.start({
        uploadToServer: false,
        crashpadDir,
      });
    } catch (error) {
      // eslint-disable-next-line no-console
      console.warn("[crashpad] start failed; continuing without crash capture:", error);
    }
  } else {
    const { crashReporter, app } = resolveElectronCrashReporter();
    if (crashReporter && typeof crashReporter.start === "function") {
      try {
        app?.setPath?.("crashDumps", crashpadDir);
        crashReporter.start({
          uploadToServer: false,
          submitURL: "",
          ignoreSystemCrashHandler: false,
        });
      } catch (error) {
        // eslint-disable-next-line no-console
        console.warn("[crashpad] crashReporter.start failed; continuing without native dumps:", error);
      }
    }
  }
  started = true;
  activeCrashpadDir = crashpadDir;
  return { crashpadDir };
}

export function getCrashpadDir(): string | null {
  return activeCrashpadDir;
}

export interface RendererCrashEntry {
  schema: "app.crashpad.renderer.v1";
  windowLabel: string;
  exitCode: number;
  reason: string;
  capturedAt: string;
  rendererVersion?: string;
}

export function recordRendererCrash(
  crashpadDir: string,
  entry: Omit<RendererCrashEntry, "schema" | "capturedAt"> & { capturedAt?: string },
): RendererCrashEntry {
  const full: RendererCrashEntry = {
    schema: "app.crashpad.renderer.v1",
    capturedAt: entry.capturedAt ?? new Date().toISOString(),
    windowLabel: entry.windowLabel,
    exitCode: entry.exitCode,
    reason: entry.reason,
    rendererVersion: entry.rendererVersion,
  };
  const jsonlPath = join(crashpadDir, "renderer-crashes.jsonl");
  if (!existsSync(dirname(jsonlPath))) mkdirSync(dirname(jsonlPath), { recursive: true });
  if (!existsSync(crashpadDir)) mkdirSync(crashpadDir, { recursive: true });
  appendFileSync(jsonlPath, JSON.stringify(full) + "\n");

  const stamp = full.capturedAt.replace(/[:.]/g, "-");
  writeFileSync(
    join(crashpadDir, `renderer-${full.windowLabel}-${stamp}.json`),
    JSON.stringify(full, null, 2),
  );
  return full;
}

export interface MainCrashEntry {
  schema: "app.crashpad.main.v1";
  kind: "uncaughtException" | "unhandledRejection";
  name?: string;
  message: string;
  stack?: string;
  capturedAt: string;
  electronVersion?: string;
  nodeVersion?: string;
  pid?: number;
}

export function recordMainCrash(
  crashpadDir: string,
  entry: Omit<MainCrashEntry, "schema" | "capturedAt"> & { capturedAt?: string },
): MainCrashEntry {
  const full: MainCrashEntry = {
    schema: "app.crashpad.main.v1",
    capturedAt: entry.capturedAt ?? new Date().toISOString(),
    kind: entry.kind,
    name: entry.name,
    message: entry.message,
    stack: entry.stack,
    electronVersion: process.versions.electron,
    nodeVersion: process.versions.node,
    pid: process.pid,
  };
  if (!existsSync(crashpadDir)) mkdirSync(crashpadDir, { recursive: true });

  const jsonlPath = join(crashpadDir, "main-crashes.jsonl");
  appendFileSync(jsonlPath, JSON.stringify(full) + "\n");
  const stamp = full.capturedAt.replace(/[:.]/g, "-");
  writeFileSync(
    join(crashpadDir, `main-${full.kind}-${stamp}.json`),
    JSON.stringify(full, null, 2),
  );
  return full;
}

export function _resetForTests(): void {
  started = false;
  activeCrashpadDir = null;
}

export const MAIN_CRASH_EXIT_CODE = 1;

export interface MainCrashHandlerDeps {
  crashpadDir: string;
   
  exit?: (code: number) => void;
  log?: (...args: unknown[]) => void;
}

export function installMainCrashHandlers(deps: MainCrashHandlerDeps): () => void {
  const exit = deps.exit ?? ((code: number): void => process.exit(code));
  const log = deps.log ?? ((...args: unknown[]): void => console.error(...args));

  const dump = (kind: MainCrashEntry["kind"], err: unknown): void => {
    try {
      recordMainCrash(deps.crashpadDir, {
        kind,
        name: err instanceof Error ? err.name : undefined,
        message: err instanceof Error ? err.message : String(err),
        stack: err instanceof Error ? err.stack : undefined,
      });
    } catch (dumpErr) {

      log("[app-crashpad] failed to persist dump:", dumpErr);
    }
    log(`[app-crashpad] main ${kind}:`, err);
  };

  const onUncaught = (err: unknown): void => {
    dump("uncaughtException", err);
    exit(MAIN_CRASH_EXIT_CODE);
  };
  const onRejection = (reason: unknown): void => {
    dump("unhandledRejection", reason);
  };

  process.on("uncaughtException", onUncaught);
  process.on("unhandledRejection", onRejection);
  return () => {
    process.off("uncaughtException", onUncaught);
    process.off("unhandledRejection", onRejection);
  };
}
