/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import type { LspMarker } from "../../../src/ninide/platform/lsp/common/lspTypes";
import { ProxyChannel } from "../../../src/ninide/base/parts/ipc/common/ipc";
import { registerIpcChannel } from "../ipc/channelRouter";
import { collectTsDiagnostics, getAllMarkers } from "./markerStore";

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
