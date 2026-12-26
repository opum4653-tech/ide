/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { existsSync } from "node:fs";
import { extname, relative, resolve } from "node:path";
import { getAgentRuntimeConfig } from "../../../host/core/agentRuntimeConfig";
import { disposePostEditDiagWorkers, runPostEditDiagWorker } from "./diagWorker";
import { recordFileEdit, recordFileExplored, recordVerification } from "../../../../../../code/electronMain/host/context/sessionTracker";
import { getAgentScratchRoot } from "../../fs/workspace/scratchWorkspace";
import { isWithinRoot } from "../../fs/workspace/paths";
import {
  acquireProjectFileLocks,
  releaseProjectFileLocks,
  recordPeerFileEdit,
} from "../../../../../../code/electronMain/host/context/projectBlackboard";
import { detectModelFamily } from "../../../../../../code/electronMain/host/context/modelPrompts";
import { recordEditToolOutcome } from "../../fs/write/multiEditTool";
import {
  classifyVerificationEvidence,
  DEDICATED_VERIFICATION_TOOLS,
  SHELL_OR_EXECUTION_TOOLS,
} from "./verificationEvidence";

const FILE_MUTATION_TOOLS = new Set(["edit", "multiEdit", "write", "apply_patch", "astRename", "astImports", "codeFormat"]);
const EXPLORATION_READ_TOOLS = new Set(["read", "readBatch", "astOutline", "astDef", "impactAnalysis"]);
const SNAPSHOT_ELIGIBLE_TOOLS = new Set([
  "edit",
  "multiEdit",
  "write",
  "apply_patch",
  "astRename",
  "astImports",
  "codeFormat",
  "fsCopy",
  "fsMove",
  "fsTrash",
  "fsRenameBatch",
  "bash",
  "powershell",
]);
const TS_JS_EXT_RE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/i;

function extractEditedPaths(input: unknown): string[] {
  if (!input || typeof input !== "object") return [];
  const obj = input as Record<string, unknown>;
  const candidates: string[] = [];
  for (const key of ["path", "file", "file_path", "target_file"]) {
    const val = obj[key];
    if (typeof val === "string" && val.trim()) candidates.push(val.trim());
  }
  for (const field of [obj.edits, obj.items, obj.files]) {
    if (Array.isArray(field)) {
      for (const item of field) {
        if (item && typeof item === "object" && "path" in item && typeof (item as { path?: unknown }).path === "string") {
          const p = (item as { path: string }).path.trim();
          if (p) candidates.push(p);
        }
      }
    }
  }
  if (typeof obj.patchText === "string") {
    for (const m of obj.patchText.matchAll(/^\+\+\+\s+(?:b\/)?([^\r\n]+)/gm)) {
      if (m[1]) candidates.push(m[1].trim());
    }
  }
  return [...new Set(candidates)];
}

const pendingDiagBySession = new Map<
  string,
  { files: Set<string>; timer: ReturnType<typeof setTimeout>; waiters: Array<(lines: string[]) => void> }
>();

function coalescedSessionDiagnostics(
  baseCwd: string,
  sessionId: string,
  tsTargets: readonly string[],
): Promise<string[]> {
  return new Promise((resolveDone) => {
    let entry = pendingDiagBySession.get(sessionId);
    if (!entry) {
      entry = {
        files: new Set<string>(),
        waiters: [],
        timer: setTimeout(async () => {
          const batch = pendingDiagBySession.get(sessionId);
          pendingDiagBySession.delete(sessionId);
          if (!batch) return;
          const targets = Array.from(batch.files);
          const lines = await runPostEditDiagWorker(baseCwd, targets, 4500).catch(() => []);
          for (const w of batch.waiters) w(lines);
        }, 120),
      };
      pendingDiagBySession.set(sessionId, entry);
    }
    for (const f of tsTargets) entry.files.add(f);
    entry.waiters.push(resolveDone);
  });
}

export function disposeAllPostEditDiagnostics(): void {
  for (const [, entry] of pendingDiagBySession) {
    clearTimeout(entry.timer);
    for (const resolveDone of entry.waiters) resolveDone([]);
  }
  pendingDiagBySession.clear();
  disposePostEditDiagWorkers();
}

function sessionIdFromCtx(ctx: unknown): string {
  const rec = ctx as { sessionManager?: { getSessionId?: () => string }; sessionId?: string } | undefined;
  return rec?.sessionManager?.getSessionId?.() ?? rec?.sessionId ?? "default";
}

export function registerPostEditVerify(
  ninsorAgent: ExtensionAPI,
  baseCwd: string,
  onBeforeMutation?: (sessionId: string, toolCallId: string, toolName: string, input: unknown) => Promise<void>,
): void {
  ninsorAgent.on("tool_call", async (event, ctx) => {
    const activeCwd = (ctx as { cwd?: string } | undefined)?.cwd || baseCwd;
    const sessionId = sessionIdFromCtx(ctx);
    const toolCallId = (event as { toolCallId?: string }).toolCallId || `${event.toolName}:${Date.now()}`;
    if (FILE_MUTATION_TOOLS.has(event.toolName)) {
      const rawPaths = extractEditedPaths(event.input);
      if (rawPaths.length > 0) {
        const lockResult = acquireProjectFileLocks(activeCwd, sessionId, rawPaths, event.toolName);
        if (!lockResult.ok) {
          const details = lockResult.conflicts
            .map((c) => `${c.file} (locked by session ${c.holderSessionId.slice(0, 8)} via ${c.toolName})`)
            .join(", ");
          return {
            block: true,
            reason: `Concurrent edit conflict on ${details}. Wait for the peer session to finish or re-read the file before editing.`,
          };
        }
      }
    }
    if (onBeforeMutation && SNAPSHOT_ELIGIBLE_TOOLS.has(event.toolName) && getAgentRuntimeConfig().preMutationCheckpoints) {
      await onBeforeMutation(sessionId, toolCallId, event.toolName, event.input).catch(() => undefined);
    }
    return undefined;
  });

  ninsorAgent.on("turn_end", (_event, ctx) => {
    const activeCwd = (ctx as { cwd?: string } | undefined)?.cwd || baseCwd;
    releaseProjectFileLocks(activeCwd, sessionIdFromCtx(ctx));
  });

  ninsorAgent.on("agent_end", (_event, ctx) => {
    const activeCwd = (ctx as { cwd?: string } | undefined)?.cwd || baseCwd;
    releaseProjectFileLocks(activeCwd, sessionIdFromCtx(ctx));
  });

  ninsorAgent.on("session_shutdown", (_event, ctx) => {
    const activeCwd = (ctx as { cwd?: string } | undefined)?.cwd || baseCwd;
    const sessionId = sessionIdFromCtx(ctx);
    releaseProjectFileLocks(activeCwd, sessionId);
    const pending = pendingDiagBySession.get(sessionId);
    if (pending) {
      clearTimeout(pending.timer);
      pendingDiagBySession.delete(sessionId);
      for (const resolveDone of pending.waiters) resolveDone([]);
    }
  });

  ninsorAgent.on("tool_result", async (event, ctx) => {
    const activeCwd = (ctx as { cwd?: string } | undefined)?.cwd || baseCwd;
    const sessionId = sessionIdFromCtx(ctx);
    if (FILE_MUTATION_TOOLS.has(event.toolName)) {
      const rawPaths = extractEditedPaths(event.input);
      releaseProjectFileLocks(activeCwd, sessionId, rawPaths);
      const model = (ctx as { getModel?: () => { id?: string; provider?: string } | undefined } | undefined)?.getModel?.();
      recordEditToolOutcome(detectModelFamily(model?.id, model?.provider), event.toolName, !event.isError);
    }

    if (DEDICATED_VERIFICATION_TOOLS.has(event.toolName) || SHELL_OR_EXECUTION_TOOLS.has(event.toolName)) {
      const classified = classifyVerificationEvidence({
        toolName: event.toolName,
        input: event.input,
        details: (event as { details?: unknown }).details,
        content: (event as { content?: unknown }).content,
        isError: event.isError,
        activeCwd,
      });
      if (classified.isVerification) {
        recordVerification(activeCwd, {
          tool: event.toolName,
          target: classified.target,
          ok: classified.ok,
          summary: classified.summary,
        });
      }
      return undefined;
    }

    if (!event.isError && EXPLORATION_READ_TOOLS.has(event.toolName)) {
      for (const rawPath of extractEditedPaths(event.input)) {
        recordFileExplored(activeCwd, resolve(activeCwd, rawPath));
      }
      return undefined;
    }

    if (event.isError || !FILE_MUTATION_TOOLS.has(event.toolName)) return undefined;
    const rawPaths = extractEditedPaths(event.input);
    const scratchRoot = getAgentScratchRoot();
    for (const rawPath of rawPaths) {
      const absPath = resolve(activeCwd, rawPath);
      if (isWithinRoot(scratchRoot, absPath) || !isWithinRoot(activeCwd, absPath)) {
        continue;
      }
      const relNorm = relative(activeCwd, absPath).replace(/\\/g, "/");
      if (relNorm.startsWith(".app/") || relNorm.startsWith(".ninide/")) {
        continue;
      }
      recordFileEdit(activeCwd, absPath);
      recordPeerFileEdit(activeCwd, sessionId, absPath, event.toolName);
    }

    const tsTargets = rawPaths
      .map((p) => resolve(activeCwd, p))
      .filter((abs) => TS_JS_EXT_RE.test(extname(abs)) && existsSync(abs));
    if (tsTargets.length === 0) return undefined;

    const verifyCfg = getAgentRuntimeConfig();
    if (!verifyCfg.postEditDiagnostics && !verifyCfg.autoVerifyTypes) return undefined;
    const diagLines = await coalescedSessionDiagnostics(activeCwd, sessionId, tsTargets);

    if (diagLines.length === 0) return undefined;
    const hints: string[] = [];
    if (verifyCfg.autoVerifyTests) hints.push("Run targeted unit tests for the modified module before finishing.");
    if (verifyCfg.autoVerifyLint) hints.push("Run ESLint check on modified files before finishing.");
    const extraHint = hints.length > 0 ? `\n${hints.join("\n")}` : "";
    const warningBlock = `\n<postEditDiagnostics count="${diagLines.length}">\n${diagLines.join("\n")}\nFix these diagnostics before concluding.${extraHint}\n</postEditDiagnostics>`;
    const content = Array.isArray(event.content) ? [...event.content] : [];
    content.push({ type: "text" as const, text: warningBlock });
    return { content };
  });
}
