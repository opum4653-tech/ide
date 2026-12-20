/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFile, spawn } from "node:child_process";
import { readdir, stat } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { promisify } from "node:util";
import {
  createCodingTools,
  createFindTool,
  createGrepTool,
  createLsTool,
  createPowerShellTool,
} from "@earendil-works/pi-coding-agent";
import type { AgentTool } from "@earendil-works/pi-agent-core";

const execFileAsync = promisify(execFile);

export type SessionExecutionTarget =
  | { kind: "local" }
  | { kind: "worktree"; path: string; branch?: string }
  | {
      kind: "ssh";
      host: string;
      user?: string;
      port: number;
      remotePath: string;
      label?: string;
    };

export interface SshExecResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

const sessionTargets = new Map<string, SessionExecutionTarget>();

export function getSessionExecutionTarget(sessionId?: string | null): SessionExecutionTarget {
  if (!sessionId) return { kind: "local" };
  return sessionTargets.get(sessionId) ?? { kind: "local" };
}

export function setSessionExecutionTarget(
  sessionId: string | undefined | null,
  target: SessionExecutionTarget,
): SessionExecutionTarget {
  const normalized: SessionExecutionTarget =
    target.kind === "ssh"
      ? {
          kind: "ssh",
          host: target.host.trim(),
          ...(target.user?.trim() ? { user: target.user.trim() } : {}),
          port: Math.max(1, Math.min(65535, Math.floor(target.port || 22))),
          remotePath: normalizeRemotePosixPath(target.remotePath || "."),
          ...(target.label?.trim() ? { label: target.label.trim() } : {}),
        }
      : target.kind === "worktree"
        ? {
            kind: "worktree",
            path: target.path.trim(),
            ...(target.branch?.trim() ? { branch: target.branch.trim() } : {}),
          }
        : { kind: "local" };
  if (sessionId && sessionId.trim()) {
    sessionTargets.set(sessionId.trim(), normalized);
  }
  return normalized;
}

export function clearSessionExecutionTarget(sessionId: string): void {
  sessionTargets.delete(sessionId);
}

export function __resetSessionExecutionTargetsForTest(): void {
  sessionTargets.clear();
}

export function normalizeRemotePosixPath(rawPath: string): string {
  const replaced = rawPath.replace(/\\/g, "/").trim();
  if (!replaced) return ".";
  const isAbs = replaced.startsWith("/");
  const segments: string[] = [];
  for (const part of replaced.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (segments.length > 0 && segments[segments.length - 1] !== "..") {
        segments.pop();
      } else if (!isAbs) {
        segments.push("..");
      }
      continue;
    }
    segments.push(part);
  }
  const joined = segments.join("/");
  return isAbs ? `/${joined}` : joined || ".";
}

/**
 * Resolves a candidate path against a remote POSIX root (inspired by OpenHands RemoteWorkspaceMixin).
 */
export function resolveRemotePosixPath(baseRemotePath: string, candidatePath?: string): string {
  const base = normalizeRemotePosixPath(baseRemotePath || "/");
  const candidate = (candidatePath ?? "").replace(/\\/g, "/").trim();
  if (!candidate || candidate === ".") return base;
  if (candidate.startsWith("/")) return normalizeRemotePosixPath(candidate);
  if (base === "/") return normalizeRemotePosixPath(`/${candidate}`);
  return normalizeRemotePosixPath(`${base}/${candidate}`);
}

export function shellQuotePosix(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function formatSshDestination(target: Extract<SessionExecutionTarget, { kind: "ssh" }>): string {
  return target.user ? `${target.user}@${target.host}` : target.host;
}

function sshBaseArgs(target: Extract<SessionExecutionTarget, { kind: "ssh" }>): string[] {
  return [
    "-p",
    String(target.port),
    "-o",
    "BatchMode=yes",
    "-o",
    "ConnectTimeout=10",
    "-o",
    "StrictHostKeyChecking=accept-new",
    formatSshDestination(target),
  ];
}

export async function runSshRemoteCommand(
  target: Extract<SessionExecutionTarget, { kind: "ssh" }>,
  remoteCommand: string,
  options?: {
    stdin?: string;
    signal?: AbortSignal;
    timeoutMs?: number;
    onData?: (chunk: Buffer) => void;
  },
): Promise<SshExecResult> {
  return new Promise((resolveDone, rejectDone) => {
    const child = spawn("ssh", [...sshBaseArgs(target), remoteCommand], {
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const finish = (err?: Error, exitCode = 0) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      options?.signal?.removeEventListener("abort", onAbort);
      if (err) {
        rejectDone(err);
      } else {
        resolveDone({
          exitCode,
          stdout: Buffer.concat(stdoutChunks).toString("utf8"),
          stderr: Buffer.concat(stderrChunks).toString("utf8"),
        });
      }
    };

    const onAbort = () => {
      try {
        child.kill("SIGTERM");
      } catch {
        // ignore kill errors
      }
      finish(new Error("SSH remote command aborted"));
    };

    if (options?.signal) {
      if (options.signal.aborted) {
        onAbort();
        return;
      }
      options.signal.addEventListener("abort", onAbort, { once: true });
    }

    if (options?.timeoutMs && options.timeoutMs > 0) {
      timer = setTimeout(() => {
        try {
          child.kill("SIGTERM");
        } catch {
          // ignore
        }
        finish(new Error(`SSH command timed out after ${options.timeoutMs}ms`));
      }, options.timeoutMs);
    }

    child.stdout?.on("data", (chunk: Buffer) => {
      stdoutChunks.push(chunk);
      options?.onData?.(chunk);
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      stderrChunks.push(chunk);
      options?.onData?.(chunk);
    });
    child.on("error", (err) => finish(err));
    child.on("close", (code) => finish(undefined, code ?? 0));

    if (options?.stdin !== undefined) {
      child.stdin?.end(options.stdin, "utf8");
    } else {
      child.stdin?.end();
    }
  });
}

export async function verifySshConnection(opts: {
  host: string;
  user?: string;
  port: number;
  remotePath?: string;
}): Promise<{
  ok: boolean;
  target: string;
  port: number;
  remotePath?: string;
  output?: string;
  error?: string;
  needsInteractiveAuth?: boolean;
}> {
  const destination = opts.user ? `${opts.user}@${opts.host}` : opts.host;
  const remoteCheck = opts.remotePath
    ? `cd ${shellQuotePosix(opts.remotePath)} && pwd`
    : "pwd";
  try {
    const { stdout } = await execFileAsync(
      "ssh",
      [
        "-p",
        String(opts.port),
        "-o",
        "BatchMode=yes",
        "-o",
        "ConnectTimeout=8",
        "-o",
        "StrictHostKeyChecking=accept-new",
        destination,
        remoteCheck,
      ],
      {
        timeout: 12_000,
        windowsHide: true,
        maxBuffer: 1024 * 1024,
      },
    );
    const lines = stdout.trim().split(/\r?\n/).filter(Boolean);
    const resolvedPwd = lines[lines.length - 1]?.trim() || opts.remotePath || ".";
    return {
      ok: true,
      target: destination,
      port: opts.port,
      remotePath: resolvedPwd,
      output: stdout.trim(),
    };
  } catch (error) {
    const stderr =
      error && typeof error === "object" && "stderr" in error && typeof error.stderr === "string"
        ? error.stderr.trim()
        : error instanceof Error
          ? error.message
          : String(error);
    const needsInteractiveAuth = /permission denied|publickey|password|passphrase|host key verification/i.test(stderr);
    return {
      ok: false,
      target: destination,
      port: opts.port,
      ...(opts.remotePath ? { remotePath: opts.remotePath } : {}),
      error: stderr || "SSH connection failed",
      needsInteractiveAuth,
    };
  }
}

async function executeSshBaseTool(
  toolName: string,
  target: Extract<SessionExecutionTarget, { kind: "ssh" }>,
  params: Record<string, unknown>,
  signal: AbortSignal | undefined,
  onUpdate: ((partial: { content: Array<{ type: "text"; text: string }>; details: unknown }) => void) | undefined,
): Promise<{ content: Array<{ type: "text"; text: string }>; details?: unknown }> {
  const root = target.remotePath || ".";

  if (toolName === "bash" || toolName === "powershell") {
    const command = String(params.command ?? "").trim();
    if (!command) throw new Error("Command cannot be empty.");
    const timeoutSec = typeof params.timeout === "number" && params.timeout > 0 ? params.timeout : undefined;
    const wrapped = `cd ${shellQuotePosix(root)} && ${command}`;
    let liveAcc = "";
    const res = await runSshRemoteCommand(target, wrapped, {
      signal,
      timeoutMs: timeoutSec ? timeoutSec * 1000 : 120_000,
      onData: (chunk) => {
        liveAcc = `${liveAcc}${chunk.toString("utf8")}`.slice(-8000);
        onUpdate?.({ content: [{ type: "text", text: liveAcc }], details: { remoteTarget: formatSshDestination(target) } });
      },
    });
    const combined = [res.stdout, res.stderr].filter(Boolean).join(res.stdout && res.stderr ? "\n" : "");
    if (res.exitCode !== 0) {
      throw new Error(`${combined || "(no output)"}\n\nCommand exited with code ${res.exitCode}`);
    }
    return {
      content: [{ type: "text", text: combined || "(Command completed cleanly with no output)" }],
      details: { exitCode: res.exitCode, remoteTarget: formatSshDestination(target), remotePath: root },
    };
  }

  if (toolName === "read") {
    const remotePath = resolveRemotePosixPath(root, String(params.path ?? ""));
    const res = await runSshRemoteCommand(
      target,
      `test -f ${shellQuotePosix(remotePath)} && cat ${shellQuotePosix(remotePath)}`,
      { signal, timeoutMs: 30_000 },
    );
    if (res.exitCode !== 0) {
      throw new Error(res.stderr.trim() || `Cannot read remote file: ${remotePath}`);
    }
    const allLines = res.stdout.split(/\r?\n/);
    const offset = typeof params.offset === "number" && params.offset > 0 ? Math.floor(params.offset) : 1;
    const limit = typeof params.limit === "number" && params.limit > 0 ? Math.floor(params.limit) : 2000;
    const slice = allLines.slice(offset - 1, offset - 1 + limit);
    return {
      content: [{ type: "text", text: slice.join("\n") }],
      details: { remoteTarget: formatSshDestination(target), remotePath, totalLines: allLines.length },
    };
  }

  if (toolName === "write") {
    const remotePath = resolveRemotePosixPath(root, String(params.path ?? ""));
    const content = String(params.content ?? "");
    const dirCmd = `mkdir -p "$(dirname ${shellQuotePosix(remotePath)})" && cat > ${shellQuotePosix(remotePath)}`;
    const res = await runSshRemoteCommand(target, dirCmd, {
      stdin: content,
      signal,
      timeoutMs: 30_000,
    });
    if (res.exitCode !== 0) {
      throw new Error(res.stderr.trim() || `Failed to write remote file: ${remotePath}`);
    }
    return {
      content: [{ type: "text", text: `Successfully wrote ${content.length} bytes to ${remotePath} on ${formatSshDestination(target)}` }],
      details: { remoteTarget: formatSshDestination(target), remotePath },
    };
  }

  if (toolName === "edit") {
    const remotePath = resolveRemotePosixPath(root, String(params.path ?? ""));
    const edits = Array.isArray(params.edits) ? (params.edits as Array<{ oldText?: unknown; newText?: unknown }>) : [];
    if (edits.length === 0) throw new Error("At least one edit is required.");
    const readRes = await runSshRemoteCommand(target, `cat ${shellQuotePosix(remotePath)}`, { signal, timeoutMs: 30_000 });
    if (readRes.exitCode !== 0) {
      throw new Error(readRes.stderr.trim() || `Cannot read remote file for edit: ${remotePath}`);
    }
    let text = readRes.stdout;
    for (const entry of edits) {
      const oldText = String(entry.oldText ?? "");
      const newText = String(entry.newText ?? "");
      if (!oldText) throw new Error("oldText cannot be empty.");
      const idx = text.indexOf(oldText);
      if (idx === -1) throw new Error(`Could not find exact text in ${remotePath}: ${oldText.slice(0, 80)}`);
      if (text.indexOf(oldText, idx + oldText.length) !== -1) {
        throw new Error(`Found multiple occurrences of oldText in ${remotePath}; provide more surrounding context.`);
      }
      text = `${text.slice(0, idx)}${newText}${text.slice(idx + oldText.length)}`;
    }
    const writeRes = await runSshRemoteCommand(target, `cat > ${shellQuotePosix(remotePath)}`, {
      stdin: text,
      signal,
      timeoutMs: 30_000,
    });
    if (writeRes.exitCode !== 0) {
      throw new Error(writeRes.stderr.trim() || `Failed saving edited remote file: ${remotePath}`);
    }
    return {
      content: [{ type: "text", text: `Successfully edited ${remotePath} on ${formatSshDestination(target)}.` }],
      details: { remoteTarget: formatSshDestination(target), remotePath },
    };
  }

  if (toolName === "ls") {
    const remotePath = resolveRemotePosixPath(root, typeof params.path === "string" ? params.path : ".");
    const limit = typeof params.limit === "number" && params.limit > 0 ? Math.floor(params.limit) : 500;
    const res = await runSshRemoteCommand(
      target,
      `ls -1ap ${shellQuotePosix(remotePath)} | head -n ${limit}`,
      { signal, timeoutMs: 20_000 },
    );
    if (res.exitCode !== 0) {
      throw new Error(res.stderr.trim() || `Cannot list remote path: ${remotePath}`);
    }
    return {
      content: [{ type: "text", text: res.stdout.trim() || "(empty directory)" }],
      details: { remoteTarget: formatSshDestination(target), remotePath },
    };
  }

  if (toolName === "find") {
    const remoteDir = resolveRemotePosixPath(root, typeof params.path === "string" ? params.path : ".");
    const pattern = String(params.pattern ?? "*").trim() || "*";
    const limit = typeof params.limit === "number" && params.limit > 0 ? Math.floor(params.limit) : 500;
    const cmd = `cd ${shellQuotePosix(remoteDir)} && find . -maxdepth 8 -path '*/.git' -prune -o -name ${shellQuotePosix(pattern)} -print | head -n ${limit}`;
    const res = await runSshRemoteCommand(target, cmd, { signal, timeoutMs: 25_000 });
    return {
      content: [{ type: "text", text: res.stdout.trim() || "No files found matching pattern" }],
      details: { remoteTarget: formatSshDestination(target), remotePath: remoteDir },
    };
  }

  // grep
  const remoteDir = resolveRemotePosixPath(root, typeof params.path === "string" ? params.path : ".");
  const pattern = String(params.pattern ?? "");
  const limit = typeof params.limit === "number" && params.limit > 0 ? Math.floor(params.limit) : 100;
  const ignoreCase = params.ignoreCase ? "-i" : "";
  const fixed = params.literal ? "-F" : "";
  const globFlag = typeof params.glob === "string" && params.glob.trim() ? `-g ${shellQuotePosix(params.glob.trim())}` : "";
  const cmd = `cd ${shellQuotePosix(remoteDir)} && (command -v rg >/dev/null && rg -n ${ignoreCase} ${fixed} ${globFlag} -- ${shellQuotePosix(pattern)} . | head -n ${limit} || grep -rn ${ignoreCase} ${fixed} -- ${shellQuotePosix(pattern)} . | head -n ${limit})`;
  const res = await runSshRemoteCommand(target, cmd, { signal, timeoutMs: 25_000 });
  return {
    content: [{ type: "text", text: res.stdout.trim() || "No matches found" }],
    details: { remoteTarget: formatSshDestination(target), remotePath: remoteDir },
  };
}

/**
 * Wraps Pi's local built-in coding tools so every core tool dynamically executes on either
 * the local workspace or the active session's bound Remote Machine (SSH).
 */
export function buildSessionBaseToolsOverride(sessionId: string, localCwd: string): Record<string, AgentTool<any>> {
  const localTools: AgentTool<any>[] = [
    ...createCodingTools(localCwd),
    createFindTool(localCwd),
    createGrepTool(localCwd),
    createLsTool(localCwd),
    createPowerShellTool(localCwd),
  ];
  const overridden: Record<string, AgentTool<any>> = {};

  for (const localTool of localTools) {
    overridden[localTool.name] = {
      ...localTool,
      execute: async (toolCallId, params, signal, onUpdate) => {
        const target = getSessionExecutionTarget(sessionId);
        if (target.kind !== "ssh") {
          if (localTool.name === "read") {
            const rawPath = typeof (params as { path?: unknown } | undefined)?.path === "string"
              ? (params as { path: string }).path.trim()
              : "";
            if (rawPath) {
              const abs = isAbsolute(rawPath) ? resolve(rawPath) : resolve(localCwd, rawPath);
              const st = await stat(abs).catch(() => null);
              if (st?.isDirectory()) {
                const entries = await readdir(abs, { withFileTypes: true }).catch(() => []);
                entries.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
                const maxItems = 250;
                const listed = entries
                  .slice(0, maxItems)
                  .map((e) => (e.isDirectory() ? `${e.name}/` : e.name));
                if (entries.length > maxItems) {
                  listed.push(`... [${entries.length - maxItems} more entries; use 'find' or 'ls']`);
                }
                return {
                  content: [
                    {
                      type: "text",
                      text: `Directory listing for ${abs} (use 'ls' or 'find' for directories):\n${listed.join("\n") || "(empty directory)"}`,
                    },
                  ],
                  details: { ok: true, kind: "directory", path: abs, count: entries.length },
                } as unknown as ReturnType<AgentTool<any>["execute"]>;
              }
            }
          }
          return localTool.execute(toolCallId, params, signal, onUpdate);
        }
        return executeSshBaseTool(
          localTool.name,
          target,
          (params && typeof params === "object" ? params : {}) as Record<string, unknown>,
          signal,
          onUpdate as ((partial: { content: Array<{ type: "text"; text: string }>; details: unknown }) => void) | undefined,
        ) as ReturnType<AgentTool<any>["execute"]>;
      },
    };
  }

  return overridden;
}
