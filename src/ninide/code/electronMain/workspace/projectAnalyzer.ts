/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFile } from "node:child_process";
import { existsSync, promises as fs } from "node:fs";
import { basename, join, resolve } from "node:path";

import { beginDiagnosticSpan, endDiagnosticSpan } from "../diagnostics/flightRecorder";
import { scanProjectInWorker, type ComputeLanguageCount } from "../worker/computeWorkerHost";

export type WorkspaceAnalysisPhase = "idle" | "analyzing" | "analyzed" | "error";

export interface WorkspaceGitSummary {
  branch: string;
  dirtyCount: number;
}

export interface WorkspaceAnalysisSnapshot {
  cwd: string;
  phase: WorkspaceAnalysisPhase;
  projectName: string;
  fileCount: number;
  dirCount: number;
  truncated: boolean;
  languages: ComputeLanguageCount[];
  packageManager: string | null;
  stack: string[];
  entrypoints: string[];
  git: WorkspaceGitSummary | null;
  durationMs: number;
  analyzedAt?: number;
  error?: string;
}

const ANALYSIS_CACHE_TTL_MS = 60_000;
const MAX_CACHED_WORKSPACES = 24;

const analysisCache = new Map<string, { at: number; snapshot: WorkspaceAnalysisSnapshot }>();
const inFlightScans = new Map<string, Promise<WorkspaceAnalysisSnapshot>>();

function normalizeWorkspaceKey(cwd: string): string {
  const abs = resolve(cwd);
  return process.platform === "win32" ? abs.toLowerCase() : abs;
}

function readGitSummaryAsync(cwd: string): Promise<WorkspaceGitSummary | null> {
  if (!existsSync(join(cwd, ".git"))) {
    return Promise.resolve(null);
  }
  return new Promise((resolvePromise) => {
    execFile(
      "git",
      ["status", "--porcelain=v1", "-b"],
      {
        cwd,
        timeout: 3500,
        windowsHide: true,
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
      },
      (err, stdout) => {
        if (err) {
          resolvePromise(null);
          return;
        }
        const lines = stdout.split(/\r?\n/).filter(Boolean);
        const head = lines[0] ?? "";
        const branch = head.startsWith("## ")
          ? head.slice(3).split("...")[0]!.trim() || "HEAD"
          : "HEAD";
        resolvePromise({
          branch,
          dirtyCount: Math.max(0, lines.length - 1),
        });
      },
    );
  });
}

function emitWorkspaceAnalysisUpdate(
  snapshot: WorkspaceAnalysisSnapshot,
  onProgress?: (snapshot: WorkspaceAnalysisSnapshot) => void,
): void {
  onProgress?.(snapshot);
}

function storeCachedAnalysis(key: string, snapshot: WorkspaceAnalysisSnapshot): void {
  analysisCache.set(key, { at: Date.now(), snapshot });
  if (analysisCache.size > MAX_CACHED_WORKSPACES) {
    const oldest = analysisCache.keys().next().value;
    if (oldest) analysisCache.delete(oldest);
  }
}

export function getWorkspaceAnalysisStatus(rawCwd: string): WorkspaceAnalysisSnapshot {
  const cwd = resolve(rawCwd);
  const key = normalizeWorkspaceKey(cwd);
  const entry = analysisCache.get(key);
  if (entry) {
    return entry.snapshot;
  }
  return {
    cwd,
    phase: "idle",
    projectName: basename(cwd) || cwd,
    fileCount: 0,
    dirCount: 0,
    truncated: false,
    languages: [],
    packageManager: null,
    stack: [],
    entrypoints: [],
    git: null,
    durationMs: 0,
  };
}

export function invalidateWorkspaceAnalysis(rawCwd: string): void {
  const key = normalizeWorkspaceKey(rawCwd);
  analysisCache.delete(key);
}

export async function analyzeWorkspaceProject(
  rawCwd: string,
  options: { force?: boolean; onProgress?: (snapshot: WorkspaceAnalysisSnapshot) => void } = {},
): Promise<WorkspaceAnalysisSnapshot> {
  const cwd = resolve(rawCwd);
  const key = normalizeWorkspaceKey(cwd);
  const force = Boolean(options.force);
  const now = Date.now();

  if (!force) {
    const cached = analysisCache.get(key);
    if (cached && cached.snapshot.phase === "analyzed" && now - cached.at < ANALYSIS_CACHE_TTL_MS) {
      emitWorkspaceAnalysisUpdate(cached.snapshot, options.onProgress);
      return cached.snapshot;
    }
    const pending = inFlightScans.get(key);
    if (pending) {
      return pending;
    }
  }

  const analyzingSnapshot: WorkspaceAnalysisSnapshot = {
    cwd,
    phase: "analyzing",
    projectName: basename(cwd) || cwd,
    fileCount: 0,
    dirCount: 0,
    truncated: false,
    languages: [],
    packageManager: null,
    stack: [],
    entrypoints: [],
    git: null,
    durationMs: 0,
  };

  storeCachedAnalysis(key, analyzingSnapshot);
  emitWorkspaceAnalysisUpdate(analyzingSnapshot, options.onProgress);

  let runPromise: Promise<WorkspaceAnalysisSnapshot> | null = null;
  runPromise = (async (): Promise<WorkspaceAnalysisSnapshot> => {
    const spanId = beginDiagnosticSpan("workspace.analyze", { detail: cwd });
    const startedAt = Date.now();
    try {
      const stat = await fs.stat(cwd);
      if (!stat.isDirectory()) {
        throw new Error(`Workspace path is not a directory: ${cwd}`);
      }

      const [workerResult, git] = await Promise.all([
        scanProjectInWorker({
          root: cwd,
          maxFiles: 8000,
          maxDirs: 1200,
          deadlineMs: 4500,
        }),
        readGitSummaryAsync(cwd),
      ]);

      const completed: WorkspaceAnalysisSnapshot = {
        cwd: workerResult.root,
        phase: "analyzed",
        projectName: workerResult.projectName,
        fileCount: workerResult.fileCount,
        dirCount: workerResult.dirCount,
        truncated: workerResult.truncated,
        languages: workerResult.languages,
        packageManager: workerResult.packageManager,
        stack: workerResult.stack,
        entrypoints: workerResult.entrypoints,
        git,
        durationMs: Date.now() - startedAt,
        analyzedAt: Date.now(),
      };
      storeCachedAnalysis(key, completed);
      emitWorkspaceAnalysisUpdate(completed, options.onProgress);
      endDiagnosticSpan(spanId, { warnThresholdMs: 5000, category: "freeze" });
      return completed;
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      const failed: WorkspaceAnalysisSnapshot = {
        ...analyzingSnapshot,
        phase: "error",
        durationMs: Date.now() - startedAt,
        error: errMsg,
      };
      storeCachedAnalysis(key, failed);
      emitWorkspaceAnalysisUpdate(failed, options.onProgress);
      endDiagnosticSpan(spanId, { error, category: "freeze" });
      return failed;
    } finally {
      if (runPromise && inFlightScans.get(key) === runPromise) {
        inFlightScans.delete(key);
      }
    }
  })();

  inFlightScans.set(key, runPromise);
  return runPromise;
}
