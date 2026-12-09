/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import type { LspMarker } from "../../../platform/lsp/common/lspTypes";
import { ProxyChannel } from "../../../base/parts/ipc/common/ipc";
import { registerIpcChannel } from "../ipc/channelRouter";
import { collectTsDiagnostics, getAllMarkers } from "./markerStore";

export interface LspLanguageSpec {
  languageId: string;
  extensions: readonly string[];
  rootMarkers: readonly string[];
  commandCandidates: readonly { command: string; args: readonly string[] }[];
}

export const MULTI_LANG_LSP_SPECS: readonly LspLanguageSpec[] = [
  {
    languageId: "typescript",
    extensions: [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"],
    rootMarkers: ["tsconfig.json", "jsconfig.json", "package.json"],
    commandCandidates: [{ command: "typescript-language-server", args: ["--stdio"] }],
  },
  {
    languageId: "python",
    extensions: [".py", ".pyi"],
    rootMarkers: ["pyproject.toml", "pyrightconfig.json", "requirements.txt", "setup.py", ".venv"],
    commandCandidates: [
      { command: "pyright-langserver", args: ["--stdio"] },
      { command: "pylsp", args: [] },
    ],
  },
  {
    languageId: "php",
    extensions: [".php", ".phtml"],
    rootMarkers: ["composer.json", "artisan"],
    commandCandidates: [
      { command: "intelephense", args: ["--stdio"] },
      { command: "phpactor", args: ["language-server"] },
    ],
  },
  {
    languageId: "go",
    extensions: [".go"],
    rootMarkers: ["go.work", "go.mod"],
    commandCandidates: [{ command: "gopls", args: ["serve"] }],
  },
  {
    languageId: "rust",
    extensions: [".rs"],
    rootMarkers: ["Cargo.toml"],
    commandCandidates: [{ command: "rust-analyzer", args: [] }],
  },
];

export function matchLspSpecForFile(filePath: string): LspLanguageSpec | undefined {
  const ext = extname(filePath).toLowerCase();
  return MULTI_LANG_LSP_SPECS.find((spec) => spec.extensions.includes(ext));
}

export function walkUpProjectRoot(
  targetFilePath: string,
  rootMarkers: readonly string[],
  boundaryRoot?: string,
): string {
  const absFile = resolve(targetFilePath);
  const startDir = existsSync(absFile) && !extname(absFile) ? absFile : dirname(absFile);
  const stopAt = boundaryRoot ? resolve(boundaryRoot) : undefined;
  let cursor = startDir;
  for (let depth = 0; depth < 24; depth += 1) {
    for (const marker of rootMarkers) {
      if (existsSync(join(cursor, marker))) {
        return cursor;
      }
    }
    if (stopAt && cursor.toLowerCase() === stopAt.toLowerCase()) break;
    const parent = dirname(cursor);
    if (parent === cursor) break;
    if (stopAt && !parent.toLowerCase().startsWith(stopAt.toLowerCase())) break;
    cursor = parent;
  }
  return stopAt ?? startDir;
}

function isCommandAvailable(cmd: string): boolean {
  const locator = process.platform === "win32" ? "where" : "which";
  const res = spawnSync(locator, [cmd], { stdio: "ignore", windowsHide: true });
  return res.status === 0;
}

export class LspServerRegistry {
  private readonly connections = new Map<string, StdioLspConnection>();
  private readonly executableCache = new Map<string, boolean>();

  resolveRootForFile(filePath: string, workspaceBoundary?: string): { spec?: LspLanguageSpec; rootDir: string } {
    const spec = matchLspSpecForFile(filePath);
    if (!spec) {
      return { rootDir: workspaceBoundary ? resolve(workspaceBoundary) : dirname(resolve(filePath)) };
    }
    return {
      spec,
      rootDir: walkUpProjectRoot(filePath, spec.rootMarkers, workspaceBoundary),
    };
  }

  getOrStartServerForFile(filePath: string, workspaceBoundary?: string): StdioLspConnection | null {
    const { spec, rootDir } = this.resolveRootForFile(filePath, workspaceBoundary);
    if (!spec) return null;
    const key = `${spec.languageId}::${rootDir}`;
    const existing = this.connections.get(key);
    if (existing) return existing;

    for (const candidate of spec.commandCandidates) {
      let available = this.executableCache.get(candidate.command);
      if (available === undefined) {
        available = isCommandAvailable(candidate.command);
        this.executableCache.set(candidate.command, available);
      }
      if (!available) continue;
      const conn = startStdioLspServer(candidate.command, candidate.args, rootDir, spec.languageId);
      this.connections.set(key, conn);
      return conn;
    }
    return null;
  }

  listActiveServers(): Array<{ languageId: string; cwd: string }> {
    return [...this.connections.values()].map((c) => ({ languageId: c.languageId, cwd: c.cwd }));
  }

  disposeAll(): void {
    for (const conn of this.connections.values()) {
      conn.dispose();
    }
    this.connections.clear();
  }
}

const sharedLspRegistry = new LspServerRegistry();

export function getLspServerRegistry(): LspServerRegistry {
  return sharedLspRegistry;
}

export function disposeAllLspServers(): void {
  sharedLspRegistry.disposeAll();
}

export interface StdioLspConnection {
  languageId: string;
  cwd: string;
  request: (method: string, params: unknown) => Promise<unknown>;
  notify: (method: string, params: unknown) => void;
  dispose: () => void;
}

export function startStdioLspServer(command: string, args: readonly string[], cwd: string, languageId: string): StdioLspConnection {
  const child: ChildProcessWithoutNullStreams = spawn(command, [...args], {
    cwd,
    stdio: "pipe",
    windowsHide: true,
  });

  let nextId = 1;
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  let buffer = Buffer.alloc(0);

  function sendFrame(payload: unknown): void {
    const json = Buffer.from(JSON.stringify(payload), "utf8");
    const header = Buffer.from(`Content-Length: ${json.length}\r\n\r\n`, "ascii");
    if (child.stdin.writable) child.stdin.write(Buffer.concat([header, json]));
  }

  child.stdout.on("data", (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (true) {
      const sepIdx = buffer.indexOf("\r\n\r\n");
      if (sepIdx < 0) break;
      const headerStr = buffer.subarray(0, sepIdx).toString("ascii");
      const m = /Content-Length:\s*(\d+)/i.exec(headerStr);
      if (!m) {
        buffer = buffer.subarray(sepIdx + 4);
        continue;
      }
      const len = Number(m[1]);
      const bodyStart = sepIdx + 4;
      if (buffer.length < bodyStart + len) break;
      const body = buffer.subarray(bodyStart, bodyStart + len).toString("utf8");
      buffer = buffer.subarray(bodyStart + len);
      try {
        const msg = JSON.parse(body) as { id?: number; result?: unknown; error?: { message?: string } };
        if (typeof msg.id === "number") {
          const entry = pending.get(msg.id);
          if (entry) {
            pending.delete(msg.id);
            if (msg.error) entry.reject(new Error(msg.error.message || "LSP error"));
            else entry.resolve(msg.result);
          }
        }
      } catch {
        // Ignore malformed JSON-RPC frames
      }
    }
  });

  child.on("close", () => {
    for (const p of pending.values()) p.reject(new Error(`${languageId} LSP server exited`));
    pending.clear();
  });

  return {
    languageId,
    cwd,
    request: (method, params) =>
      new Promise((resolvePromise, rejectPromise) => {
        const id = nextId++;
        pending.set(id, { resolve: resolvePromise, reject: rejectPromise });
        sendFrame({ jsonrpc: "2.0", id, method, params });
      }),
    notify: (method, params) => {
      sendFrame({ jsonrpc: "2.0", method, params });
    },
    dispose: () => {
      try {
        child.kill();
      } catch {
        // Ignore
      }
    },
  };
}

let lspChannelRegistered = false;

export function registerLspIpcChannel(resolveCwd: () => string): void {
  if (lspChannelRegistered) return;
  lspChannelRegistered = true;
  registerIpcChannel(
    "lsp",
    ProxyChannel.fromService({
      async getMarkers(arg?: { file?: string; limit?: number }): Promise<LspMarker[]> {
        const cwd = resolveCwd();
        try {
          if (arg?.file) return collectTsDiagnostics(cwd, arg.file, arg.limit ?? 80);
        } catch {
          // Fall back to cached markers
        }
        return getAllMarkers(arg?.limit ?? 100);
      },
      async checkProject(arg?: { cwd?: string; limit?: number }): Promise<LspMarker[]> {
        const cwd = arg?.cwd || resolveCwd();
        try {
          return collectTsDiagnostics(cwd, undefined, arg?.limit ?? 80);
        } catch {
          return [];
        }
      },
    }),
  );
}
