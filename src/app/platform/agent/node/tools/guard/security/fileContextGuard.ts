/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Claude Code / OpenHands FileReadTracker stale-edit protection.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { statSync } from "node:fs";
import { resolveScopedToolPath } from "../../fs/workspace/scopedPaths";

interface TrackedFileRead {
  mtimeMs: number;
  sizeBytes: number;
  readAt: number;
}

const READ_TOOLS = new Set(["read", "readBatch", "docRead", "fsStat", "astOutline", "astFnBody"]);
const EDIT_TOOLS = new Set(["edit", "edit_file", "write", "write_file", "multiEdit", "multi_edit", "apply_patch"]);

function extractTargetPaths(params: unknown): string[] {
  if (!params || typeof params !== "object") return [];
  const rec = params as Record<string, unknown>;
  const out: string[] = [];
  for (const field of ["path", "file", "filePath", "targetPath"]) {
    if (typeof rec[field] === "string" && rec[field].trim()) out.push(rec[field]);
  }
  for (const arrayField of ["items", "files", "edits"] as const) {
    if (Array.isArray(rec[arrayField])) {
      for (const e of rec[arrayField]) {
        if (typeof e === "string" && e.trim()) {
          out.push(e);
        } else if (e && typeof e === "object") {
          const er = e as Record<string, unknown>;
          const p = er.path ?? er.filePath ?? er.file;
          if (typeof p === "string" && p.trim()) out.push(p);
        }
      }
    }
  }
  return [...new Set(out)];
}

export class FileReadTracker {
  private readonly reads = new Map<string, TrackedFileRead>();

  private key(sessionId: string, absPath: string): string {
    const norm = process.platform === "win32" ? absPath.toLowerCase() : absPath;
    return `${sessionId || "default"}::${norm}`;
  }

  recordRead(sessionId: string, absPath: string): boolean {
    try {
      const st = statSync(absPath);
      if (!st.isFile()) return false;
      this.reads.set(this.key(sessionId, absPath), {
        mtimeMs: st.mtimeMs,
        sizeBytes: st.size,
        readAt: Date.now(),
      });
      return true;
    } catch {
      return false;
    }
  }

  refreshAfterEdit(sessionId: string, absPath: string): void {
    this.recordRead(sessionId, absPath);
  }

  checkBeforeEdit(sessionId: string, absPath: string): { stale: boolean; reason?: string } {
    const tracked = this.reads.get(this.key(sessionId, absPath));
    if (!tracked) return { stale: false };
    try {
      const st = statSync(absPath);
      if (!st.isFile()) return { stale: false };
      if (Math.abs(st.mtimeMs - tracked.mtimeMs) > 2 || st.size !== tracked.sizeBytes) {
        return {
          stale: true,
          reason: `Stale file context: '${absPath}' changed externally on disk since last read. Re-read before editing.`,
        };
      }
      return { stale: false };
    } catch {
      return { stale: false };
    }
  }

  clearSession(sessionId: string): void {
    const prefix = `${sessionId || "default"}::`;
    for (const k of this.reads.keys()) {
      if (k.startsWith(prefix)) this.reads.delete(k);
    }
  }
}

const sharedReadTracker = new FileReadTracker();

export function getSharedFileReadTracker(): FileReadTracker {
  return sharedReadTracker;
}

export function registerFileContextGuard(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  ninsorAgent.on("tool_result", (event, ctx) => {
    const cwd = (ctx as { cwd?: string } | undefined)?.cwd || baseCwd;
    const sid = (ctx as { sessionManager?: { getSessionId?: () => string } } | undefined)?.sessionManager?.getSessionId?.() ?? "default";

    if (READ_TOOLS.has(event.toolName) || EDIT_TOOLS.has(event.toolName)) {
      const accessMode = READ_TOOLS.has(event.toolName) ? "read" : "write";
      for (const rawPath of extractTargetPaths(event.input)) {
        try {
          const abs = resolveScopedToolPath(cwd, rawPath, { ctx, mode: accessMode });
          sharedReadTracker.recordRead(sid, abs);
        } catch {
          // Ignore invalid/out-of-root paths safely
        }
      }
    }
    return undefined;
  });

  ninsorAgent.on("tool_call", (event, ctx) => {
    if (!EDIT_TOOLS.has(event.toolName)) return undefined;
    const cwd = (ctx as { cwd?: string } | undefined)?.cwd || baseCwd;
    const sid = (ctx as { sessionManager?: { getSessionId?: () => string } } | undefined)?.sessionManager?.getSessionId?.() ?? "default";

    for (const rawPath of extractTargetPaths(event.input)) {
      try {
        const abs = resolveScopedToolPath(cwd, rawPath, { ctx, mode: "write" });
        const check = sharedReadTracker.checkBeforeEdit(sid, abs);
        if (check.stale) {
          return { block: true, reason: check.reason };
        }
      } catch {
        // Path boundary checks are enforced by resolveToolPath in tool execution
      }
    }
    return undefined;
  });
}
