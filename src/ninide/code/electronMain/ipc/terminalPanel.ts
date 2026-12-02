/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";

import { app, ipcMain, type BrowserWindow } from "electron";
import { spawn as spawnPty, type IPty } from "node-pty";

export interface DetectedTerminalProfile {
  profileName: string;
  path: string;
  args?: string[];
  icon: string;
  isDefault: boolean;
}

interface TerminalSession {
  id: string;
  cwd: string;
  cols: number;
  rows: number;
  pty: IPty;
}

const sessions = new Map<string, TerminalSession>();

const MAX_SESSIONS = 12;
const OUTPUT_CHUNK_CAP = 8 * 1024;

function detectProfiles(): DetectedTerminalProfile[] {
  const profiles: DetectedTerminalProfile[] = [];
  if (process.platform === "win32") {
    const is32On64 = Object.prototype.hasOwnProperty.call(process.env, "PROCESSOR_ARCHITEW6432");
    const windir = process.env.windir || "C:\\Windows";
    const system32 = join(windir, is32On64 ? "Sysnative" : "System32");

    const pwshCandidates = [
      join(process.env.ProgramFiles || "C:\\Program Files", "PowerShell", "7", "pwsh.exe"),
      join(process.env.ProgramFiles || "C:\\Program Files", "PowerShell", "7-preview", "pwsh.exe"),
    ];
    for (const pwsh of pwshCandidates) {
      if (existsSync(pwsh)) {
        profiles.push({
          profileName: "PowerShell",
          path: pwsh,
          args: ["-NoLogo"],
          icon: "terminal-powershell",
          isDefault: true,
        });
        break;
      }
    }

    const winPs = join(system32, "WindowsPowerShell", "v1.0", "powershell.exe");
    profiles.push({
      profileName: "Windows PowerShell",
      path: existsSync(winPs) ? winPs : "powershell.exe",
      args: ["-NoLogo"],
      icon: "terminal-powershell",
      isDefault: profiles.length === 0,
    });

    const cmdPath = join(system32, "cmd.exe");
    profiles.push({
      profileName: "Command Prompt",
      path: existsSync(cmdPath) ? cmdPath : "cmd.exe",
      args: [],
      icon: "terminal-cmd",
      isDefault: false,
    });

    const gitBashCandidates = [
      join(process.env.ProgramFiles || "C:\\Program Files", "Git", "bin", "bash.exe"),
      join(process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)", "Git", "bin", "bash.exe"),
      join(process.env.LocalAppData || "", "Programs", "Git", "bin", "bash.exe"),
    ];
    for (const bash of gitBashCandidates) {
      if (bash && existsSync(bash)) {
        profiles.push({
          profileName: "Git Bash",
          path: bash,
          args: ["--login", "-i"],
          icon: "terminal-bash",
          isDefault: false,
        });
        break;
      }
    }
    return profiles;
  }

  const defaultShell = process.env.SHELL || "/bin/bash";
  const candidates = Array.from(
    new Set([defaultShell, "/bin/zsh", "/bin/bash", "/usr/bin/fish", "/bin/sh"]),
  );
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    const base = candidate.split("/").pop() || "sh";
    profiles.push({
      profileName: base,
      path: candidate,
      args: ["-i"],
      icon: base === "bash" ? "terminal-bash" : base === "zsh" ? "terminal-bash" : "terminal",
      isDefault: candidate === defaultShell,
    });
  }
  if (profiles.length === 0) {
    profiles.push({
      profileName: "sh",
      path: "/bin/sh",
      args: ["-i"],
      icon: "terminal",
      isDefault: true,
    });
  }
  return profiles;
}

function resolveShellLaunch(
  requestedShellPath: unknown,
  requestedArgs: unknown,
): { file: string; args: string[]; profileName: string; icon: string } {
  const detected = detectProfiles();
  if (typeof requestedShellPath === "string" && requestedShellPath.trim()) {
    const match = detected.find(
      (profile) =>
        profile.path.toLowerCase() === requestedShellPath.trim().toLowerCase() ||
        profile.profileName.toLowerCase() === requestedShellPath.trim().toLowerCase(),
    );
    if (!match) {
      throw new Error(`terminal: unsupported shell profile ${requestedShellPath}`);
    }
    const args = Array.isArray(requestedArgs)
      ? requestedArgs.filter((item): item is string => typeof item === "string")
      : (match.args ?? []);
    return {
      file: match.path,
      args,
      profileName: match.profileName,
      icon: match.icon,
    };
  }
  const fallback = detected.find((p) => p.isDefault) ?? detected[0];
  return {
    file: fallback.path,
    args: fallback.args ?? [],
    profileName: fallback.profileName,
    icon: fallback.icon,
  };
}

function terminalDimension(value: unknown, fallback: number, max: number): number {
  const dimension = Number(value);
  return Number.isFinite(dimension) && dimension > 0
    ? Math.min(max, Math.max(1, Math.floor(dimension)))
    : fallback;
}

function sendTo(win: BrowserWindow | null | undefined, channel: string, payload: unknown): void {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function sendOutput(getWindow: () => Electron.BrowserWindow | null, id: string, data: string): void {
  let chunk = "";
  let chunkBytes = 0;
  for (const character of data) {
    const characterBytes = Buffer.byteLength(character, "utf8");
    if (chunkBytes + characterBytes > OUTPUT_CHUNK_CAP && chunk) {
      sendTo(getWindow(), "terminal:output", { id, data: chunk });
      chunk = "";
      chunkBytes = 0;
    }
    chunk += character;
    chunkBytes += characterBytes;
  }
  if (chunk) sendTo(getWindow(), "terminal:output", { id, data: chunk });
}

export function registerTerminalPanelIpc(options: {
  getWindow: () => Electron.BrowserWindow | null;

  isTrustedCwd: (cwd: string) => Promise<boolean>;
   
  getTrustedRoot: () => string | null;
}): void {
  ipcMain.handle("terminal:profiles", () => {
    return detectProfiles();
  });

  ipcMain.handle("terminal:create", async (_e, args: unknown) => {
    const input = (args ?? {}) as {
      cwd?: unknown;
      cols?: unknown;
      rows?: unknown;
      shellPath?: unknown;
      args?: unknown;
    };
    const defaultHome = resolve(homedir());
    const requested = typeof input.cwd === "string" && input.cwd.trim() ? input.cwd : defaultHome;
    const cwd = resolve(isAbsolute(requested) ? requested : resolve(defaultHome, requested));
    const trusted = options.getTrustedRoot();
    const samePath = (a: string, b: string) =>
      process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
    const contained = trusted ? (() => {
      const resolvedTrusted = resolve(trusted);
      const lhs = process.platform === "win32" ? resolvedTrusted.toLowerCase() : resolvedTrusted;
      const rhs = process.platform === "win32" ? cwd.toLowerCase() : cwd;
      const rel = relative(lhs, rhs);
      return !rel.startsWith("..") && !isAbsolute(rel);
    })() : false;
    const isDefaultHome = samePath(cwd, defaultHome);
    if (!isDefaultHome && !contained && !(await options.isTrustedCwd(cwd))) {
      throw new Error(`terminal: cwd is not a trusted workspace (grant folder trust first): ${cwd}`);
    }
    if (sessions.size >= MAX_SESSIONS) {
      throw new Error(`terminal: too many sessions (max ${MAX_SESSIONS})`);
    }
    const { file, args: shellArgs, profileName, icon } = resolveShellLaunch(input.shellPath, input.args);
    const cols = terminalDimension(input.cols, 120, 500);
    const rows = terminalDimension(input.rows, 30, 200);
    const pty = spawnPty(file, shellArgs, {
      cwd,
      env: { ...process.env, TERM: "xterm-256color", TERM_PROGRAM: "vscode" },
      name: "xterm-256color",
      cols,
      rows,
    });
    const id = `term-${randomUUID().slice(0, 8)}`;
    const session: TerminalSession = {
      id,
      cwd,
      cols,
      rows,
      pty,
    };
    sessions.set(id, session);

    pty.onData((data) => sendOutput(options.getWindow, id, data));
    pty.onExit(({ exitCode }) => {
      sessions.delete(id);
      sendTo(options.getWindow(), "terminal:exit", { id, code: exitCode });
    });

    return { id, pid: pty.pid, cwd, shell: file, profileName, icon };
  });

  ipcMain.handle("terminal:input", (_e, args: unknown) => {
    const input = (args ?? {}) as { id?: unknown; data?: unknown };
    const session = sessions.get(String(input.id ?? ""));
    if (!session) throw new Error(`terminal: unknown session ${String(input.id)}`);
    session.pty.write(String(input.data ?? ""));
    return { ok: true };
  });

  ipcMain.handle("terminal:resize", (_e, args: unknown) => {
    const input = (args ?? {}) as { id?: unknown; cols?: unknown; rows?: unknown };
    const session = sessions.get(String(input.id ?? ""));
    if (!session) throw new Error(`terminal: unknown session ${String(input.id)}`);
    session.cols = terminalDimension(input.cols, session.cols, 500);
    session.rows = terminalDimension(input.rows, session.rows, 200);
    session.pty.resize(session.cols, session.rows);
    return { ok: true };
  });

  ipcMain.handle("terminal:kill", (_e, args: unknown) => {
    const input = (args ?? {}) as { id?: unknown };
    const session = sessions.get(String(input.id ?? ""));
    if (!session) return { ok: true };
    session.pty.kill();
    sessions.delete(session.id);
    return { ok: true };
  });

  app.once("before-quit", () => {
    killAllTerminalSessions();
  });
}

export function killAllTerminalSessions(): void {
  for (const session of sessions.values()) {
    try {
      session.pty.kill();
    } catch {
       
    }
  }
  sessions.clear();
}
