/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { buildWorkspaceRepoMap } from "../../../ipc/repomap";

export interface ActiveEditorContext {
  activeFile?: string;
  cursorLine?: number;
  selectionPreview?: string;
}

let cachedEditorContext: ActiveEditorContext = {};

export function setActiveEditorContext(next: ActiveEditorContext): void {
  cachedEditorContext = { ...next };
}

export function getActiveEditorContext(): ActiveEditorContext {
  return cachedEditorContext;
}

function quickGitSummary(cwd: string): Promise<{ branch: string; dirtyCount: number } | null> {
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
        const dirtyCount = Math.max(0, lines.length - 1);
        resolvePromise({ branch, dirtyCount });
      },
    );
  });
}

let cachedRepoSummary: { cwd: string; text: string; at: number } | null = null;

async function cachedTopRepoMap(cwd: string): Promise<string> {
  const now = Date.now();
  if (cachedRepoSummary && cachedRepoSummary.cwd === cwd && now - cachedRepoSummary.at < 60_000) {
    return cachedRepoSummary.text;
  }
  try {
    const res = await buildWorkspaceRepoMap(cwd, 15);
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

  const [git, repoTop] = await Promise.all([quickGitSummary(cwd), cachedTopRepoMap(cwd)]);
  const editor = getActiveEditorContext();

  const lines: string[] = [
    `<environment>`,
    `cwd: ${cwd}`,
    `os: ${process.platform} (${process.arch}), node: ${process.version}`,
    `stack: ${stacks.join(", ") || "Generic"}`,
  ];
  if (git) lines.push(`git: branch=${git.branch}, dirtyFiles=${git.dirtyCount}`);
  if (editor.activeFile) {
    lines.push(`activeFile: ${editor.activeFile}${editor.cursorLine ? `:${editor.cursorLine}` : ""}`);
    if (editor.selectionPreview) {
      lines.push(`selection:\n${editor.selectionPreview.slice(0, 1200)}`);
    }
  }
  if (repoTop) {
    lines.push(`keyModules:\n${repoTop}`);
  }
  lines.push(`</environment>`);
  return lines.join("\n");
}
