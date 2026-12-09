/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { buildWorkspaceRepoMap } from "../../../ipc/repomap";
import { getWorkspaceAnalysisStatus } from "../../../workspace/projectAnalyzer";
import { formatLiveTerminalStateBlock } from "../tools/terminal/terminalState";

export interface OpenTabSnapshot {
  path: string;
  label?: string;
  isActive?: boolean;
  isDirty?: boolean;
}

export interface ActiveEditorContext {
  activeFile?: string;
  cursorLine?: number;
  selectionPreview?: string;
  openTabs?: OpenTabSnapshot[];
  terminalSelection?: string;
  terminalLastCommand?: string;
  searchResultsSummary?: string;
}

let cachedEditorContext: ActiveEditorContext = {};

export function setActiveEditorContext(next: ActiveEditorContext): void {
  cachedEditorContext = { ...cachedEditorContext, ...next };
}

export function getActiveEditorContext(): ActiveEditorContext {
  return cachedEditorContext;
}

interface GitSummary {
  branch: string;
  dirtyCount: number;
  dirtyPreview: string[];
}

function quickGitSummary(cwd: string): Promise<GitSummary | null> {
  if (!existsSync(join(cwd, ".git"))) return Promise.resolve(null);
  return new Promise((resolvePromise) => {
    execFile(
      "git",
      ["status", "--porcelain=v1", "-b"],
      { cwd, timeout: 2500, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } },
      (err, stdout) => {
        if (err) return resolvePromise(null);
        const lines = stdout.split(/\r?\n/).filter(Boolean);
        const head = lines[0] ?? "";
        const branch = head.startsWith("## ") ? head.slice(3).split("...")[0]!.trim() : "HEAD";
        const fileLines = lines.slice(1);
        const dirtyPreview = fileLines.slice(0, 12).map((l) => l.trim());
        resolvePromise({ branch, dirtyCount: fileLines.length, dirtyPreview });
      },
    );
  });
}

interface PackageSummary {
  name?: string;
  scripts: string[];
  frameworks: string[];
}

let cachedPkgSummary: { cwd: string; value: PackageSummary | null; at: number } | null = null;

async function readPackageSummary(cwd: string): Promise<PackageSummary | null> {
  const now = Date.now();
  if (cachedPkgSummary && cachedPkgSummary.cwd === cwd && now - cachedPkgSummary.at < 30_000) {
    return cachedPkgSummary.value;
  }
  const pkgPath = join(cwd, "package.json");
  if (!existsSync(pkgPath)) {
    cachedPkgSummary = { cwd, value: null, at: now };
    return null;
  }
  try {
    const raw = await readFile(pkgPath, "utf8");
    const parsed = JSON.parse(raw) as {
      name?: unknown;
      scripts?: Record<string, unknown>;
      dependencies?: Record<string, unknown>;
      devDependencies?: Record<string, unknown>;
    };
    const scripts = parsed.scripts && typeof parsed.scripts === "object"
      ? Object.keys(parsed.scripts).slice(0, 14)
      : [];
    const allDeps = new Set([
      ...Object.keys(parsed.dependencies ?? {}),
      ...Object.keys(parsed.devDependencies ?? {}),
    ]);
    const frameworkHints = [
      ["electron", "Electron"],
      ["react", "React"],
      ["next", "Next.js"],
      ["vite", "Vite"],
      ["vitest", "Vitest"],
      ["jest", "Jest"],
      ["typescript", "TypeScript"],
      ["tailwindcss", "TailwindCSS"],
      ["playwright", "Playwright"],
    ]
      .filter(([dep]) => allDeps.has(dep))
      .map(([, label]) => label);
    const value: PackageSummary = {
      name: typeof parsed.name === "string" ? parsed.name : undefined,
      scripts,
      frameworks: frameworkHints,
    };
    cachedPkgSummary = { cwd, value, at: now };
    return value;
  } catch {
    cachedPkgSummary = { cwd, value: null, at: now };
    return null;
  }
}

let cachedRepoSummary: { cwd: string; text: string; at: number } | null = null;

async function cachedTopRepoMap(cwd: string): Promise<string> {
  const now = Date.now();
  if (cachedRepoSummary && cachedRepoSummary.cwd === cwd && now - cachedRepoSummary.at < 60_000) {
    return cachedRepoSummary.text;
  }
  try {
    const res = await Promise.race([
      buildWorkspaceRepoMap(cwd, 15, { fast: true, maxWalkFiles: 220, deadlineMs: 1_000 }),
      new Promise<{ files: Array<{ file: string }> }>((resolveTimeout) => {
        setTimeout(() => resolveTimeout({ files: [] }), 1_100);
      }),
    ]);
    const lines = res.files.slice(0, 12).map((f) => `- ${f.file}`);
    const text = lines.join("\n");
    cachedRepoSummary = { cwd, text, at: now };
    return text;
  } catch {
    return "";
  }
}

export async function buildDynamicEnvBlock(cwd: string): Promise<string> {
  const stacks: string[] = [];
  if (existsSync(join(cwd, "package.json"))) stacks.push("Node/TypeScript");
  if (existsSync(join(cwd, "Cargo.toml"))) stacks.push("Rust/Cargo");
  if (existsSync(join(cwd, "pyproject.toml")) || existsSync(join(cwd, "requirements.txt"))) stacks.push("Python");

  const [git, repoTop, pkg] = await Promise.all([
    quickGitSummary(cwd),
    cachedTopRepoMap(cwd),
    readPackageSummary(cwd),
  ]);
  const editor = getActiveEditorContext();
  const analyzed = getWorkspaceAnalysisStatus(cwd);

  const lines: string[] = [
    `<environment>`,
    `cwd: ${cwd}`,
    `os: ${process.platform} (${process.arch}), node: ${process.version}`,
    `stack: ${stacks.join(", ") || "Generic"}`,
  ];
  if (analyzed.phase === "analyzed") {
    const langSummary = analyzed.languages.slice(0, 4).map((l) => `${l.name}:${l.count}`).join(", ");
    lines.push(`analyzedProject: ${analyzed.projectName} (${analyzed.fileCount} files across ${analyzed.dirCount} dirs${langSummary ? `; ${langSummary}` : ""})`);
  }
  if (pkg) {
    if (pkg.name) lines.push(`projectName: ${pkg.name}`);
    if (pkg.frameworks.length > 0) lines.push(`frameworks: ${pkg.frameworks.join(", ")}`);
    if (pkg.scripts.length > 0) lines.push(`packageScripts: ${pkg.scripts.join(", ")}`);
  }
  if (git) {
    lines.push(`git: branch=${git.branch}, dirtyFiles=${git.dirtyCount}`);
    if (git.dirtyPreview.length > 0) {
      lines.push(`dirtyPaths:\n${git.dirtyPreview.map((p) => `- ${p}`).join("\n")}`);
    }
  }
  if (editor.activeFile) {
    lines.push(`activeFile: ${editor.activeFile}${editor.cursorLine ? `:${editor.cursorLine}` : ""}`);
    if (editor.selectionPreview) {
      lines.push(`selection:\n${editor.selectionPreview.slice(0, 1200)}`);
    }
  }
  if (repoTop) {
    lines.push(`keyModules:\n${repoTop}`);
  }
  const terminalsBlock = formatLiveTerminalStateBlock();
  if (terminalsBlock) {
    lines.push(terminalsBlock);
  }
  lines.push(`</environment>`);
  return lines.join("\n");
}
