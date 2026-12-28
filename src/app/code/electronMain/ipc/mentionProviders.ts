/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { ProxyChannel } from "../../../base/parts/ipc/common/ipc";
import { listManagedTerminals } from "../../../platform/agent/node/tools/terminal/pty/ptyStore";
import { collectTsDiagnostics } from "../../../platform/workspace/lsp/node/markerStore";
import { registerIpcChannel } from "./channelRouter";
import { queryWorkspaceSymbols } from "./repomap";

export interface ContextMentionHit {
  absPath: string;
  path: string;
  kind: "file" | "folder" | "symbol" | "git" | "problems" | "terminal";
  detail?: string;
}

function quickGit(args: readonly string[], cwd: string): Promise<string> {
  return new Promise((resolvePromise) => {
    execFile(
      "git",
      [...args],
      { cwd, timeout: 4000, maxBuffer: 2 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } },
      (err, stdout) => resolvePromise(err ? "" : stdout.trim()),
    );
  });
}

let mentionChannelRegistered = false;

export function registerMentionIpcChannel(resolveCwd: () => string): void {
  if (mentionChannelRegistered) return;
  mentionChannelRegistered = true;

  registerIpcChannel(
    "mention",
    ProxyChannel.fromService({
      async query(arg?: { query?: string; cwd?: string }): Promise<ContextMentionHit[]> {
        const cwd = resolve(arg?.cwd || resolveCwd());
        const q = (arg?.query ?? "").trim();
        const lower = q.toLowerCase();

        if (lower.startsWith("sym:") || lower.startsWith("symbol:")) {
          const symQuery = q.replace(/^sym(?:bol)?:/i, "").trim();
          const syms = await queryWorkspaceSymbols(cwd, symQuery || "", 25);
          return syms.map((s) => ({
            absPath: resolve(cwd, s.file),
            path: `sym:${s.name} (${s.file}:${s.line})`,
            kind: "symbol",
            detail: s.signature,
          }));
        }

        if (lower.startsWith("git")) {
          const branch = await quickGit(["rev-parse", "--abbrev-ref", "HEAD"], cwd);
          return [
            { absPath: "git:diff", path: "git:diff", kind: "git", detail: "Unstaged working tree diff" },
            { absPath: "git:staged", path: "git:staged", kind: "git", detail: "Staged changes (--cached)" },
            { absPath: "git:status", path: "git:status", kind: "git", detail: `Branch ${branch || "HEAD"} status` },
            { absPath: "git:log", path: "git:log", kind: "git", detail: "Last 15 commits" },
          ];
        }

        if (lower.startsWith("prob") || lower.startsWith("err") || lower.startsWith("diag")) {
          const markers = collectTsDiagnostics(cwd, undefined, 25);
          if (markers.length === 0) {
            return [{ absPath: "problems", path: "problems", kind: "problems", detail: "0 TypeScript errors detected" }];
          }
          return markers.slice(0, 15).map((m) => ({
            absPath: m.file,
            path: `problems:${m.code ?? "DIAG"} ${m.file.split(/[\\/]/).pop()}:${m.line}`,
            kind: "problems",
            detail: m.message,
          }));
        }

        if (lower.startsWith("term")) {
          const terms = listManagedTerminals();
          if (terms.length === 0) {
            return [{ absPath: "terminal", path: "terminal", kind: "terminal", detail: "Active managed PTY sessions (none open)" }];
          }
          return terms.map((t) => ({
            absPath: t.id,
            path: `terminal:${t.id}`,
            kind: "terminal",
            detail: `${t.title} (pid=${t.pid ?? "?"})`,
          }));
        }

        const quickProviders: ContextMentionHit[] = [
          { absPath: "sym:", path: "sym:", kind: "symbol", detail: "Search TypeScript/Rust/Python AST symbols" },
          { absPath: "git:diff", path: "git:diff", kind: "git", detail: "Include current git diff & branch status" },
          { absPath: "problems", path: "problems", kind: "problems", detail: "Include live TypeScript/LSP errors" },
          { absPath: "terminal", path: "terminal", kind: "terminal", detail: "Include latest terminal output" },
        ];
        return quickProviders.filter((p) => !lower || p.path.toLowerCase().includes(lower));
      },

      async resolve(arg: { key: string; cwd?: string }): Promise<string> {
        const cwd = resolve(arg?.cwd || resolveCwd());
        const key = String(arg?.key ?? "").trim();
        if (key === "git:diff") return await quickGit(["diff"], cwd) || "(clean unstaged tree)";
        if (key === "git:staged") return await quickGit(["diff", "--cached"], cwd) || "(no staged changes)";
        if (key === "git:status") return await quickGit(["status", "-sb"], cwd) || "(clean)";
        if (key === "git:log") return await quickGit(["log", "-15", "--oneline"], cwd) || "(no commits)";
        if (key === "problems") {
          const markers = collectTsDiagnostics(cwd, undefined, 50);
          return markers.map((m) => `${m.file}:${m.line}:${m.column} [${m.severity}] ${m.message}`).join("\n") || "0 problems.";
        }
        if (key.startsWith("terminal")) {
          const terms = listManagedTerminals();
          return terms.map((t) => `[${t.id} ${t.title}]\n${t.buffer.slice(-3000)}`).join("\n\n") || "(no active terminal buffer)";
        }
        return "";
      },
    }),
  );
}
