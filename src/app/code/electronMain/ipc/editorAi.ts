/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFile } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { ProxyChannel } from "../../../base/parts/ipc/common/ipc";
import { setActiveEditorContext } from "../../../platform/agent/node/context/envSnapshot";
import { getAgentWorkerClient } from "../agent/workerClient";
import { listFileSnapshots, sameSnapshotPath } from "../../../platform/agent/node/sessions/rewindSnapshot";
import {
  generateInlineCompletion,
  generateInlineEdit,
  type InlineCompletionRequest,
  type InlineEditRequest,
  type ScopedModelCall,
} from "@app/extensions";
import { registerIpcChannel } from "./channelRouter";

function assertPathInsideRoot(root: string, target: string, label: string): string {
  if (!target || target.includes("\0")) {
    throw new Error(`Invalid ${label} path`);
  }
  const absRoot = resolve(root);
  const absTarget = isAbsolute(target) ? resolve(target) : resolve(absRoot, target);
  let realRoot = absRoot;
  let realTarget = absTarget;
  try { realRoot = realpathSync(absRoot); } catch { /* keep lexical */ }
  try { realTarget = realpathSync(absTarget); } catch { /* keep lexical */ }
  const normRoot = process.platform === "win32" ? realRoot.toLowerCase() : realRoot;
  const normTarget = process.platform === "win32" ? realTarget.toLowerCase() : realTarget;
  const rel = relative(normRoot, normTarget);
  if (rel === ".." || rel.startsWith(`..${sep}`) || rel.startsWith("../") || isAbsolute(rel)) {
    throw new Error(`${label} escapes workspace root: ${target}`);
  }
  return absTarget;
}

type RestoreSingleFileFn = (
  sessionId: string,
  filePath: string,
  options?: { cwd?: string; toolCallIds?: readonly string[] },
) => Promise<{ ok: boolean; restored: boolean; deleted: boolean; path?: string }>;

function gitShowText(cwd: string, spec: string): Promise<string | null> {
  return new Promise((resolvePromise) => {
    execFile(
      "git",
      ["show", spec],
      { cwd, timeout: 5000, maxBuffer: 4 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } },
      (err, stdout) => resolvePromise(err ? null : stdout),
    );
  });
}

let editorAiChannelRegistered = false;

export function registerEditorAiIpcChannel(
  resolveCwd: () => string,
  resolveSessionId: () => string | undefined,
  restoreSingleFile?: RestoreSingleFileFn,
  completeScoped?: ScopedModelCall,
): void {
  if (editorAiChannelRegistered) return;
  editorAiChannelRegistered = true;

  registerIpcChannel(
    "editorAi",
    ProxyChannel.fromService({
      async setEditorState(arg?: {
        activeFile?: string;
        cursorLine?: number;
        selectionPreview?: string;
        openTabs?: Array<{ path?: string; label?: string; isActive?: boolean; isDirty?: boolean }>;
        terminalSelection?: string;
        terminalLastCommand?: string;
        searchResultsSummary?: string;
      }) {
        const nextTabs = Array.isArray(arg?.openTabs)
          ? arg.openTabs
              .filter((t) => Boolean(t && typeof t.path === "string" && t.path.trim()))
              .slice(0, 60)
              .map((t) => ({
                path: String(t.path),
                ...(typeof t.label === "string" ? { label: t.label } : {}),
                ...(typeof t.isActive === "boolean" ? { isActive: t.isActive } : {}),
                ...(typeof t.isDirty === "boolean" ? { isDirty: t.isDirty } : {}),
              }))
          : undefined;
        const ctxPatch = {
          ...(arg?.activeFile !== undefined ? { activeFile: typeof arg.activeFile === "string" ? arg.activeFile : undefined } : {}),
          ...(arg?.cursorLine !== undefined ? { cursorLine: typeof arg.cursorLine === "number" ? arg.cursorLine : undefined } : {}),
          ...(arg?.selectionPreview !== undefined ? { selectionPreview: typeof arg.selectionPreview === "string" ? arg.selectionPreview : undefined } : {}),
          ...(nextTabs !== undefined ? { openTabs: nextTabs } : {}),
          ...(arg?.terminalSelection !== undefined ? { terminalSelection: typeof arg.terminalSelection === "string" ? arg.terminalSelection : undefined } : {}),
          ...(arg?.terminalLastCommand !== undefined ? { terminalLastCommand: typeof arg.terminalLastCommand === "string" ? arg.terminalLastCommand : undefined } : {}),
          ...(arg?.searchResultsSummary !== undefined ? { searchResultsSummary: typeof arg.searchResultsSummary === "string" ? arg.searchResultsSummary : undefined } : {}),
        };
        setActiveEditorContext(ctxPatch);
        const worker = getAgentWorkerClient();
        if (worker.isRunning()) {
          worker.sendEditorContext(ctxPatch);
        }
        return { ok: true };
      },

      async diffData(arg: { sessionId?: string; path: string }) {
        const sid = arg?.sessionId || resolveSessionId() || "";
        const target = String(arg?.path ?? "");
        const abs = assertPathInsideRoot(resolveCwd(), target, "diffData");
        const snapshots = sid ? (await listFileSnapshots(sid)).filter((s) => sameSnapshotPath(s.path, abs)) : [];
        const baseline = snapshots.length > 0 ? snapshots[snapshots.length - 1] : undefined;
        const before = baseline ? (baseline.exists ? baseline.content ?? "" : "") : "";
        const after = existsSync(abs) ? await readFile(abs, "utf8").catch(() => "") : "";
        return {
          path: abs,
          hasBaseline: Boolean(baseline),
          existedBefore: baseline?.exists ?? existsSync(abs),
          before,
          after,
        };
      },

      async revertFile(arg: { sessionId?: string; path: string }) {
        const sid = arg?.sessionId || resolveSessionId() || "";
        const target = String(arg?.path ?? "");
        const abs = assertPathInsideRoot(resolveCwd(), target, "revertFile");
        if (!sid) throw new Error("No active sessionId to resolve file baseline.");
        if (restoreSingleFile) {
          const restored = await restoreSingleFile(sid, abs);
          if (!restored.ok) {
            throw new Error(`No pre-edit baseline snapshot recorded for ${abs}`);
          }
          return { ok: true, path: restored.path ?? abs, restoredExistence: !restored.deleted };
        }
        const snapshots = (await listFileSnapshots(sid)).filter((s) => sameSnapshotPath(s.path, abs));
        const earliest = snapshots.length > 0 ? snapshots[snapshots.length - 1] : undefined;
        if (!earliest) {
          throw new Error(`No pre-edit baseline snapshot recorded for ${abs}`);
        }
        if (!earliest.exists) {
          if (existsSync(abs)) await rm(abs, { force: true });
        } else {
          await mkdir(dirname(abs), { recursive: true });
          await writeFile(abs, earliest.content ?? "", "utf8");
        }
        return { ok: true, path: abs, restoredExistence: earliest.exists };
      },

      async gitDiffContent(arg: { cwd?: string; path: string; staged?: boolean }) {
        const baseCwd = resolveCwd();
        const cwd = arg?.cwd ? assertPathInsideRoot(baseCwd, String(arg.cwd), "gitDiffContent cwd") : resolve(baseCwd);
        const target = String(arg?.path ?? "");
        const abs = assertPathInsideRoot(cwd, target, "gitDiffContent");
        const rel = relative(cwd, abs).replace(/\\/g, "/");
        if (arg?.staged) {
          const original = (await gitShowText(cwd, `HEAD:${rel}`)) ?? "";
          const modified = (await gitShowText(cwd, `:${rel}`)) ?? "";
          return { path: abs, original, modified };
        }
        const indexText = await gitShowText(cwd, `:${rel}`);
        const original = indexText ?? (await gitShowText(cwd, `HEAD:${rel}`)) ?? "";
        const modified = existsSync(abs) ? await readFile(abs, "utf8").catch(() => "") : "";
        return { path: abs, original, modified };
      },

      async inlineEdit(arg: InlineEditRequest) {
        if (!completeScoped) {
          throw new Error("Inline edit model runtime is not initialized.");
        }
        if (!arg || typeof arg.content !== "string" || typeof arg.instruction !== "string") {
          throw new Error("Invalid inline edit request payload.");
        }
        return generateInlineEdit(
          {
            path: String(arg.path ?? ""),
            language: String(arg.language ?? "plaintext"),
            content: arg.content,
            selectionText: typeof arg.selectionText === "string" ? arg.selectionText : undefined,
            startLine: Number(arg.startLine ?? 1),
            endLine: Number(arg.endLine ?? 1),
            instruction: arg.instruction,
          },
          completeScoped,
        );
      },

      async inlineComplete(arg: InlineCompletionRequest) {
        if (!completeScoped) {
          return { completion: "" };
        }
        if (!arg || typeof arg.content !== "string") {
          return { completion: "" };
        }
        return generateInlineCompletion(
          {
            path: String(arg.path ?? ""),
            language: String(arg.language ?? "plaintext"),
            content: arg.content,
            cursorLine: Number(arg.cursorLine ?? 1),
            cursorColumn: Number(arg.cursorColumn ?? 1),
          },
          completeScoped,
        ).catch(() => ({ completion: "" }));
      },

      async sideQuestion(arg?: { question?: string; sessionId?: string }) {
        const question = typeof arg?.question === "string" ? arg.question.trim() : "";
        if (!question) {
          throw new Error("Question text is required.");
        }
        if (!completeScoped) {
          throw new Error("Scoped model invoker is not ready yet.");
        }
        const answer = await completeScoped({
          systemPrompt:
            "Answer the developer's quick side question (/btw) concisely without modifying files or mutating workflow state. Respond clearly in plain Markdown.",
          userPrompt: question,
        });
        return { answer: String(answer ?? "").trim() };
      },
    }),
  );
}
