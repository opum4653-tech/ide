/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { scrubSecretsFromText } from "../../../../../../packages/agents/tools/src/guard/security/secretScrubber";
import { defaultAgentWorkspaceDir } from "../../../../../../packages/agents/main/src/core/hostPaths";
import { resolveStatusLineConfig, type StatusLineConfig } from "./statusLineConfig";

export interface StatusLineInputPayload {
  sessionId?: string;
  cwd?: string;
  modelId?: string;
  modelDisplayName?: string;
  usedPercentage?: number;
  costUsd?: number;
  version?: string;
  outputStyle?: string;
}

export interface StatusLineRunResult {
  ok: boolean;
  text: string;
  error?: string;
}

const COMMAND_TIMEOUT_MS = 5000;
const MAX_RAW_BYTES = 16 * 1024;
const MAX_OUTPUT_CHARS = 240;

export function buildStatusLineInput(payload: StatusLineInputPayload = {}): Record<string, unknown> {
  const cwd = resolve(payload.cwd?.trim() || defaultAgentWorkspaceDir());
  const modelId = payload.modelId?.trim() || "";
  return {
    cwd,
    session_id: payload.sessionId ?? "",
    model: {
      id: modelId,
      display_name: payload.modelDisplayName?.trim() || modelId || "unknown",
    },
    workspace: {
      current_dir: cwd,
      project_dir: cwd,
      added_dirs: [],
    },
    version: payload.version ?? "",
    output_style: { name: payload.outputStyle ?? "Default" },
    context_window: {
      used_percentage: typeof payload.usedPercentage === "number" && Number.isFinite(payload.usedPercentage)
        ? payload.usedPercentage
        : null,
    },
    cost: {
      total_cost_usd: typeof payload.costUsd === "number" && Number.isFinite(payload.costUsd) ? payload.costUsd : 0,
      total_duration_ms: 0,
      total_api_duration_ms: 0,
      total_lines_added: 0,
      total_lines_removed: 0,
    },
  };
}

// Strips ANSI escapes, OSC sequences, and control characters, then collapses to one line.
export function sanitizeStatusLineOutput(raw: string, maxChars = MAX_OUTPUT_CHARS): string {
  const withoutEscape = raw
    .replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, "")
    .replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "")
    .replace(/\u001b[@-Z\\-_]/g, "");
  const withoutControl = withoutEscape.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
  const oneLine = withoutControl.replace(/\s+/g, " ").trim();
  const scrubbed = scrubSecretsFromText(oneLine).text;
  return scrubbed.length > maxChars ? `${scrubbed.slice(0, maxChars - 3)}...` : scrubbed;
}

export async function runStatusLineCommand(
  command: string,
  input: Record<string, unknown>,
  cwd: string,
  timeoutMs = COMMAND_TIMEOUT_MS,
): Promise<StatusLineRunResult> {
  return new Promise((resolvePromise) => {
    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (result: StatusLineRunResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolvePromise(result);
    };
    const child = spawn(command, {
      shell: true,
      cwd,
      env: { ...process.env, COLUMNS: "120", LINES: "1" },
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* ignore */ }
      finish({ ok: false, text: "", error: "Status line command timed out." });
    }, timeoutMs);
    child.stdout.on("data", (chunk: Buffer) => {
      if (stdout.length < MAX_RAW_BYTES) stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      if (stderr.length < MAX_RAW_BYTES) stderr += chunk.toString("utf8");
    });
    child.on("error", (error) => {
      finish({ ok: false, text: "", error: error.message });
    });
    child.on("close", (code) => {
      if (code !== 0) {
        finish({ ok: false, text: "", error: stderr.trim() || `Status line command exited with code ${code ?? 1}.` });
        return;
      }
      finish({ ok: true, text: sanitizeStatusLineOutput(stdout) });
    });
    try {
      child.stdin.end(`${JSON.stringify(input)}\n`);
    } catch {
      // Ignore stdin write errors; the close/error handler reports the result.
    }
  });
}

export interface StatusLineState {
  config?: StatusLineConfig;
  text: string;
  padding: number;
  error?: string;
  approved: boolean;
}

const approvedCommands = new Set<string>();
let currentState: Omit<StatusLineState, "config" | "approved"> = { text: "", padding: 0 };
let lastPayload: StatusLineInputPayload = {};
let debounceTimer: ReturnType<typeof setTimeout> | undefined;
let refreshTimer: ReturnType<typeof setInterval> | undefined;
let activeCwd: string | undefined;

function approvalKey(cwd: string, command: string): string {
  return `${resolve(cwd)}::${command}`;
}

export function markStatusLineCommandApproved(cwd: string, command: string): void {
  approvedCommands.add(approvalKey(cwd, command));
}

export function isStatusLineCommandApproved(cwd: string, command: string): boolean {
  return approvedCommands.has(approvalKey(cwd, command));
}

export function getStatusLineSnapshot(): { text: string; padding: number; error?: string } {
  return currentState;
}

export async function getStatusLineState(cwd?: string | null): Promise<StatusLineState> {
  const config = await resolveStatusLineConfig(cwd ?? activeCwd);
  const effectiveCwd = resolve(cwd ?? activeCwd ?? defaultAgentWorkspaceDir());
  return {
    ...(config ? { config } : {}),
    ...currentState,
    padding: config?.padding ?? 0,
    approved: config ? isStatusLineCommandApproved(effectiveCwd, config.command) : false,
  };
}

async function executeCurrent(payload: StatusLineInputPayload, approval: (cwd: string, command: string) => Promise<boolean>): Promise<void> {
  const cwd = resolve(payload.cwd?.trim() || activeCwd || defaultAgentWorkspaceDir());
  activeCwd = cwd;
  const config = await resolveStatusLineConfig(cwd);
  if (!config) {
    currentState = { text: "", padding: 0 };
    return;
  }
  if (!isStatusLineCommandApproved(cwd, config.command)) {
    const allowed = await approval(cwd, config.command).catch(() => false);
    if (!allowed) {
      currentState = { text: "", padding: 0, error: "Status line command was not approved." };
      return;
    }
    markStatusLineCommandApproved(cwd, config.command);
  }
  const result = await runStatusLineCommand(config.command, buildStatusLineInput(payload), cwd);
  currentState = result.ok ? { text: result.text, padding: config.padding ?? 0 } : { text: "", padding: 0, error: result.error };
}

function scheduleRefresh(payload: StatusLineInputPayload, approval: (cwd: string, command: string) => Promise<boolean>): void {
  if (refreshTimer) {
    clearInterval(refreshTimer);
    refreshTimer = undefined;
  }
  const cwd = resolve(payload.cwd?.trim() || activeCwd || defaultAgentWorkspaceDir());
  void resolveStatusLineConfig(cwd).then((config) => {
    if (config?.refreshInterval) {
      refreshTimer = setInterval(() => {
        void executeCurrent(lastPayload, approval);
      }, config.refreshInterval * 1000);
    }
  });
}

export function updateStatusLine(
  payload: StatusLineInputPayload,
  approval: (cwd: string, command: string) => Promise<boolean>,
  onChange: (snapshot: { text: string; padding: number }) => void,
  options: { debounceMs?: number } = {},
): void {
  lastPayload = payload;
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    debounceTimer = undefined;
    void executeCurrent(payload, approval).then(() => {
      onChange({ text: currentState.text, padding: currentState.padding });
      scheduleRefresh(payload, approval);
    });
  }, options.debounceMs ?? 300);
}

export function resetStatusLineService(): void {
  if (debounceTimer) clearTimeout(debounceTimer);
  if (refreshTimer) clearInterval(refreshTimer);
  debounceTimer = undefined;
  refreshTimer = undefined;
  currentState = { text: "", padding: 0 };
  lastPayload = {};
  activeCwd = undefined;
  approvedCommands.clear();
}
