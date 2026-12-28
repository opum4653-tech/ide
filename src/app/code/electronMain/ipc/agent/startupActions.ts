/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFile, spawn } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { promisify } from "node:util";
import { ipcMain } from "electron";

import {
  absolutePath,
  optionalFiniteInteger,
  optionalString,
  recordValue,
  requiredString,
} from "../validation";
import {
  getSessionExecutionTarget,
  setSessionExecutionTarget,
  verifySshConnection,
  type SessionExecutionTarget,
} from "../../../../platform/agent/node/resources/remoteExecution";
import type { AgentHostIpcDeps } from "./agentHostDeps";
import { emitRendererEvent } from "./agentHostProxy";

const execFileAsync = promisify(execFile);

export interface CloneRepoResult {
  ok: boolean;
  path?: string;
  folderName?: string;
  error?: string;
}

export interface ConnectSshResult {
  ok: boolean;
  target: string;
  port: number;
  remotePath?: string;
  output?: string;
  error?: string;
  needsInteractiveAuth?: boolean;
  launchedTerminal?: boolean;
}

export interface SshConfiguredHost {
  alias: string;
  hostName?: string;
  user?: string;
  port: number;
}

export function parseSshConfigHosts(raw: string): SshConfiguredHost[] {
  const hosts: SshConfiguredHost[] = [];
  let currentAliases: string[] = [];
  let hostName: string | undefined;
  let user: string | undefined;
  let port = 22;

  const flush = () => {
    for (const alias of currentAliases) {
      if (!alias || /[*?!]/.test(alias)) continue;
      if (hosts.some((item) => item.alias === alias)) continue;
      hosts.push({
        alias,
        ...(hostName ? { hostName } : {}),
        ...(user ? { user } : {}),
        port,
      });
    }
  };

  for (const rawLine of raw.split(/\r?\n/)) {
    const cleaned = rawLine.replace(/\s+#.*$/, "").trim();
    if (!cleaned || cleaned.startsWith("#")) continue;
    const match = /^([A-Za-z]+)\s+(.+)$/.exec(cleaned);
    if (!match) continue;
    const key = match[1]!.toLowerCase();
    const val = match[2]!.trim();
    if (key === "host") {
      flush();
      currentAliases = val.split(/\s+/).filter(Boolean);
      hostName = undefined;
      user = undefined;
      port = 22;
    } else if (currentAliases.length > 0) {
      if (key === "hostname") hostName = val;
      else if (key === "user") user = val;
      else if (key === "port") {
        const parsed = Number.parseInt(val, 10);
        if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 65535) port = parsed;
      }
    }
  }
  flush();
  return hosts;
}

function sanitizeRepoUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith("-")) {
    throw new Error("Invalid repository URL");
  }
  const allowedPrefix =
    trimmed.startsWith("https://") ||
    trimmed.startsWith("http://") ||
    trimmed.startsWith("ssh://") ||
    trimmed.startsWith("git://") ||
    trimmed.startsWith("git@");
  if (!allowedPrefix) {
    throw new Error("Repository URL must start with https://, http://, ssh://, git://, or git@");
  }
  return trimmed;
}

function deriveFolderName(repoUrl: string, explicitName?: string): string {
  const candidate = explicitName?.trim() || basename(repoUrl.replace(/\/+$/, "")).replace(/\.git$/i, "");
  const clean = candidate.replace(/[<>:"/\\|?*\x00-\x1f]/g, "").trim();
  if (!clean || clean === "." || clean === "..") {
    throw new Error("Could not determine a valid target folder name");
  }
  return clean;
}

function sanitizeSshHost(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith("-") || /\s/.test(trimmed)) {
    throw new Error("Invalid SSH host");
  }
  return trimmed;
}

function sanitizeSshUser(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith("-") || /\s/.test(trimmed)) {
    throw new Error("Invalid SSH username");
  }
  return trimmed;
}

function launchInteractiveSshTerminal(target: string, port: number): void {
  if (process.platform === "win32") {
    const child = spawn(
      "cmd.exe",
      ["/c", "start", `"SSH: ${target}"`, "ssh", "-p", String(port), target],
      { detached: true, stdio: "ignore", windowsHide: false },
    );
    child.unref();
    return;
  }
  if (process.platform === "darwin") {
    const child = spawn(
      "osascript",
      ["-e", `tell application "Terminal" to do script "ssh -p ${port} ${target}"`],
      { detached: true, stdio: "ignore" },
    );
    child.unref();
    return;
  }
  const child = spawn("x-terminal-emulator", ["-e", "ssh", "-p", String(port), target], {
    detached: true,
    stdio: "ignore",
  });
  child.unref();
}

export function registerStartupActionsIpc(deps?: AgentHostIpcDeps): void {
  ipcMain.handle("startup:clone-repo", async (_event, rawArgs: unknown): Promise<CloneRepoResult> => {
    try {
      const args = recordValue(rawArgs, "startup:clone-repo.args");
      const repoUrl = sanitizeRepoUrl(requiredString(args.repoUrl, "repoUrl"));
      const parentDir = absolutePath(args.parentDir, "parentDir");
      const explicitName = optionalString(args.folderName, "folderName");

      if (!existsSync(parentDir) || !statSync(parentDir).isDirectory()) {
        return { ok: false, error: `Parent directory does not exist: ${parentDir}` };
      }

      const folderName = deriveFolderName(repoUrl, explicitName);
      const targetPath = join(parentDir, folderName);
      if (existsSync(targetPath)) {
        return { ok: false, error: `Target folder already exists: ${targetPath}` };
      }

      await execFileAsync("git", ["clone", "--", repoUrl, targetPath], {
        timeout: 120_000,
        windowsHide: true,
        maxBuffer: 4 * 1024 * 1024,
      });

      if (deps) {
        await deps.ensureAgentHost();
        await deps.agentHost.createWorkspace(targetPath, folderName).catch(() => null);
        emitRendererEvent("app://workspaces-changed", { reason: "cloned", path: targetPath });
      }

      return { ok: true, path: targetPath, folderName };
    } catch (error) {
      const message =
        error && typeof error === "object" && "stderr" in error && typeof error.stderr === "string" && error.stderr.trim()
          ? error.stderr.trim()
          : error instanceof Error
            ? error.message
            : String(error);
      return { ok: false, error: message };
    }
  });

  ipcMain.handle("startup:connect-ssh", async (_event, rawArgs: unknown): Promise<ConnectSshResult> => {
    const args = recordValue(rawArgs, "startup:connect-ssh.args");
    const host = sanitizeSshHost(requiredString(args.host, "host"));
    const user = sanitizeSshUser(optionalString(args.user, "user"));
    const port = optionalFiniteInteger(args.port, "port", 22, 1, 65535);
    if (port < 1 || port > 65535) {
      return { ok: false, target: host, port, error: "SSH port must be between 1 and 65535" };
    }
    const remotePath = optionalString(args.remotePath, "remotePath");
    const sessionId = optionalString(args.sessionId, "sessionId");
    const label = optionalString(args.label, "label");
    const bindSession = args.bindSession === true;
    const openTerminal = args.openTerminal === true;
    const target = user ? `${user}@${host}` : host;

    if (openTerminal) {
      try {
        launchInteractiveSshTerminal(target, port);
        return {
          ok: true,
          target,
          port,
          ...(remotePath ? { remotePath } : {}),
          launchedTerminal: true,
        };
      } catch (error) {
        return {
          ok: false,
          target,
          port,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    }

    const verified = await verifySshConnection({ host, user, port, remotePath });
    if (verified.ok && bindSession && sessionId) {
      const boundTarget = setSessionExecutionTarget(sessionId, {
        kind: "ssh",
        host,
        ...(user ? { user } : {}),
        port,
        remotePath: verified.remotePath || remotePath || ".",
        ...(label ? { label } : {}),
      });
      emitRendererEvent("app://execution-target-changed", { sessionId, target: boundTarget });
    }
    return verified;
  });

  ipcMain.handle("startup:get-execution-target", async (_event, rawArgs?: unknown) => {
    const sessionId =
      rawArgs && typeof rawArgs === "object" && "sessionId" in rawArgs
        ? optionalString((rawArgs as { sessionId?: unknown }).sessionId, "sessionId")
        : undefined;
    return { target: getSessionExecutionTarget(sessionId), ...(sessionId ? { sessionId } : {}) };
  });

  ipcMain.handle("startup:set-execution-target", async (_event, rawArgs: unknown) => {
    const args = recordValue(rawArgs, "startup:set-execution-target.args");
    const sessionId = optionalString(args.sessionId, "sessionId");
    const rawTarget = recordValue(args.target, "startup:set-execution-target.target");
    const kind = String(rawTarget.kind ?? "local");
    let next: SessionExecutionTarget;
    if (kind === "ssh") {
      const host = sanitizeSshHost(requiredString(rawTarget.host, "target.host"));
      const user = sanitizeSshUser(optionalString(rawTarget.user, "target.user"));
      const port = optionalFiniteInteger(rawTarget.port, "target.port", 22, 1, 65535);
      const remotePath = optionalString(rawTarget.remotePath, "target.remotePath") ?? ".";
      const label = optionalString(rawTarget.label, "target.label");
      next = setSessionExecutionTarget(sessionId, {
        kind: "ssh",
        host,
        ...(user ? { user } : {}),
        port,
        remotePath,
        ...(label ? { label } : {}),
      });
    } else if (kind === "worktree") {
      const wtPath = requiredString(rawTarget.path, "target.path");
      const branch = optionalString(rawTarget.branch, "target.branch");
      next = setSessionExecutionTarget(sessionId, {
        kind: "worktree",
        path: wtPath,
        ...(branch ? { branch } : {}),
      });
    } else {
      next = setSessionExecutionTarget(sessionId, { kind: "local" });
    }
    if (sessionId) {
      emitRendererEvent("app://execution-target-changed", { sessionId, target: next });
    }
    return { target: next, ...(sessionId ? { sessionId } : {}) };
  });

  ipcMain.handle("startup:list-ssh-hosts", async (): Promise<{ hosts: SshConfiguredHost[]; configPath: string }> => {
    const configPath = join(homedir(), ".ssh", "config");
    if (!existsSync(configPath)) {
      return { hosts: [], configPath };
    }
    try {
      const raw = await readFile(configPath, "utf8");
      return { hosts: parseSshConfigHosts(raw), configPath };
    } catch {
      return { hosts: [], configPath };
    }
  });
}
