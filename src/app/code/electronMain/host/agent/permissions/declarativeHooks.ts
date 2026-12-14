/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Declarative hook configuration & runner adapted from OpenHands SDK (`hooks/`, MIT License).
 *--------------------------------------------------------------------------------------------*/

import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { product } from "@app/product";
import { agentHome } from "@app/storage";
import { getExecutionScope } from "../../core/executionScope";
import { requestHookPermission } from "./hookPermission";

export type DeclarativeHookEventType =
  | "PreToolUse"
  | "PostToolUse"
  | "UserPromptSubmit"
  | "Stop";

export interface DeclarativeHookEntry {
  matcher?: string;
  command: string;
  timeoutMs?: number;
  sourceScope: "global" | "workspace";
}

export type DeclarativeHooksConfig = Record<DeclarativeHookEventType, DeclarativeHookEntry[]>;

export interface DeclarativeHookOutcome {
  allowed: boolean;
  blockedReason?: string;
  outputs: string[];
}

function normalizeEntries(raw: unknown, sourceScope: "global" | "workspace"): DeclarativeHookEntry[] {
  if (!Array.isArray(raw)) return [];
  const entries: DeclarativeHookEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const command = typeof rec.command === "string" ? rec.command.trim() : "";
    if (!command) continue;
    const matcher = typeof rec.matcher === "string" && rec.matcher.trim() ? rec.matcher.trim() : undefined;
    const rawTimeout = typeof rec.timeoutMs === "number" ? rec.timeoutMs : 10_000;
    const timeoutMs = Math.max(500, Math.min(30_000, Math.floor(rawTimeout)));
    entries.push({ ...(matcher ? { matcher } : {}), command, timeoutMs, sourceScope });
  }
  return entries;
}

function readHookFile(filePath: string, sourceScope: "global" | "workspace"): Partial<DeclarativeHooksConfig> {
  if (!existsSync(filePath)) return {};
  try {
    const parsed = JSON.parse(readFileSync(filePath, "utf8")) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return {
      PreToolUse: normalizeEntries(parsed.PreToolUse, sourceScope),
      PostToolUse: normalizeEntries(parsed.PostToolUse, sourceScope),
      UserPromptSubmit: normalizeEntries(parsed.UserPromptSubmit, sourceScope),
      Stop: normalizeEntries(parsed.Stop, sourceScope),
    };
  } catch {
    return {};
  }
}

export function loadDeclarativeHooks(workspaceCwd?: string): DeclarativeHooksConfig {
  const out: DeclarativeHooksConfig = {
    PreToolUse: [],
    PostToolUse: [],
    UserPromptSubmit: [],
    Stop: [],
  };
  const globalHooksPath = join(agentHome(), "hooks.json");
  const globalCfg = readHookFile(globalHooksPath, "global");
  for (const key of Object.keys(out) as DeclarativeHookEventType[]) {
    if (globalCfg[key]) out[key].push(...globalCfg[key]!);
  }
  if (workspaceCwd) {
    const wsHooksPath = join(workspaceCwd, product.dataFolderName, "hooks.json");
    const wsCfg = readHookFile(wsHooksPath, "workspace");
    for (const key of Object.keys(out) as DeclarativeHookEventType[]) {
      if (wsCfg[key]) out[key].push(...wsCfg[key]!);
    }
  }
  return out;
}

function matchesHookMatcher(matcher: string | undefined, toolName?: string): boolean {
  if (!matcher || matcher === "*") return true;
  if (!toolName) return false;
  try {
    return new RegExp(`^(?:${matcher})$`, "i").test(toolName);
  } catch {
    return toolName.toLowerCase() === matcher.toLowerCase();
  }
}

function executeShellHook(
  command: string,
  stdinPayload: Record<string, unknown>,
  cwd: string,
  timeoutMs: number,
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  return new Promise((resolvePromise) => {
    const isWin = process.platform === "win32";
    const shell = isWin ? "powershell.exe" : "sh";
    const shellArgs = isWin ? ["-NoProfile", "-Command", command] : ["-c", command];
    const child = spawn(shell, shellArgs, {
      cwd,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        // ignore kill error
      }
    }, timeoutMs);
    timer.unref?.();

    child.stdout.on("data", (chunk: Buffer) => {
      if (stdout.length < 4096) stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      if (stderr.length < 4096) stderr += chunk.toString("utf8");
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolvePromise({ exitCode: code ?? 1, stdout: stdout.trim(), stderr: stderr.trim() });
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      resolvePromise({ exitCode: 1, stdout: "", stderr: err.message });
    });
    try {
      child.stdin.write(JSON.stringify(stdinPayload));
      child.stdin.end();
    } catch {
      // ignore closed pipe
    }
  });
}

/**
 * Executes matching declarative hooks (`PreToolUse`, `PostToolUse`, `UserPromptSubmit`, `Stop`).
 * Workspace hooks require permission confirmation when execution scope is not `full_access`.
 */
export async function runDeclarativeHooks(opts: {
  eventType: DeclarativeHookEventType;
  sessionId: string;
  cwd: string;
  toolName?: string;
  toolInput?: Record<string, unknown>;
  message?: string;
  skipPermissionCheck?: boolean;
}): Promise<DeclarativeHookOutcome> {
  const cfg = loadDeclarativeHooks(opts.cwd);
  const matching = cfg[opts.eventType].filter((entry) => matchesHookMatcher(entry.matcher, opts.toolName));
  if (matching.length === 0) {
    return { allowed: true, outputs: [] };
  }

  const outputs: string[] = [];
  for (const entry of matching) {
    if (entry.sourceScope === "workspace" && !opts.skipPermissionCheck && getExecutionScope() !== "full_access") {
      const decision = await requestHookPermission(
        `Allow workspace ${opts.eventType} hook?`,
        `Workspace hook command:\n${entry.command}`,
        {
          sessionId: opts.sessionId,
          cwd: opts.cwd,
          toolName: "bash",
          pattern: entry.command,
        },
      ).catch(() => "deny");
      if (decision !== "allow") {
        return {
          allowed: false,
          blockedReason: `Workspace hook denied by permission policy (${opts.eventType})`,
          outputs,
        };
      }
    }

    const res = await executeShellHook(
      entry.command,
      {
        eventType: opts.eventType,
        sessionId: opts.sessionId,
        workingDir: opts.cwd,
        ...(opts.toolName ? { toolName: opts.toolName } : {}),
        ...(opts.toolInput ? { toolInput: opts.toolInput } : {}),
        ...(opts.message ? { message: opts.message } : {}),
      },
      opts.cwd,
      entry.timeoutMs ?? 10_000,
    );
    if (res.stdout) outputs.push(res.stdout);
    if (res.exitCode !== 0 && (opts.eventType === "PreToolUse" || opts.eventType === "UserPromptSubmit")) {
      return {
        allowed: false,
        blockedReason: res.stderr || res.stdout || `${opts.eventType} hook exited with code ${res.exitCode}`,
        outputs,
      };
    }
  }
  return { allowed: true, outputs };
}
