/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFile, spawn } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { promisify } from "node:util";
import { ipcMain } from "electron";

import {
  absolutePath,
  optionalFiniteInteger,
  optionalString,
  recordValue,
  requiredString,
} from "../../../ipc/validation";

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

export function registerStartupActionsIpc(): void {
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

    const remoteCheck = remotePath
      ? `cd ${JSON.stringify(remotePath)} && pwd`
      : "echo NINIDE_SSH_OK && uname -a";

    try {
      const { stdout } = await execFileAsync(
        "ssh",
        [
          "-p",
          String(port),
          "-o",
          "BatchMode=yes",
          "-o",
          "ConnectTimeout=8",
          "-o",
          "StrictHostKeyChecking=accept-new",
          target,
          remoteCheck,
        ],
        {
          timeout: 12_000,
          windowsHide: true,
          maxBuffer: 1024 * 1024,
        },
      );

      return {
        ok: true,
        target,
        port,
        ...(remotePath ? { remotePath } : {}),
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
        target,
        port,
        ...(remotePath ? { remotePath } : {}),
        error: stderr || "SSH connection failed",
        needsInteractiveAuth,
      };
    }
  });
}
