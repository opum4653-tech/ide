/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";

import { app, type BrowserWindow } from "electron";
import { spawn as spawnPty, type IPty } from "node-pty";
import {
  getManagedTerminal,
  killManagedTerminal,
  subscribeManagedTerminal,
} from "../../../platform/agent/node/tools/terminal/pty/ptyStore";
import { wrapIpcHandler } from "./wrap";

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
const attachedAgentUnsubs = new Map<string, () => void>();

const MAX_SESSIONS = 12;
const OUTPUT_CHUNK_CAP = 8 * 1024;
const MAX_INPUT_BYTES = 1024 * 1024;
const SAFE_SHELL_ARGS = new Set(["-nologo", "-l", "--login", "-i"]);
const SECRET_ENV_RE = /(?:API_KEY|SECRET|TOKEN|PASSWORD|CREDENTIAL|AUTH_KEY|PRIVATE_KEY|COOKIE|OPENAI_|ANTHROPIC_|GEMINI_|GOOGLE_API|AWS_SECRET)/i;

function scrubTerminalEnv(base: NodeJS.ProcessEnv): Record<string, string> {
  const clean: Record<string, string> = {};
  for (const [key, value] of Object.entries(base)) {
    if (typeof value !== "string") continue;
    if (SECRET_ENV_RE.test(key)) continue;
    clean[key] = value;
  }
  clean.TERM = "xterm-256color";
  clean.TERM_PROGRAM = "vscode";
  return clean;
}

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
      ? requestedArgs
          .filter((item): item is string => typeof item === "string" && SAFE_SHELL_ARGS.has(item.toLowerCase()))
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
  const win = getWindow();
  if (!win || win.isDestroyed() || data.length === 0) return;
  if (Buffer.byteLength(data, "utf8") <= OUTPUT_CHUNK_CAP) {
    sendTo(win, "terminal:output", { id, data });
    return;
  }
  // Slice in safe UTF-16 windows <= OUTPUT_CHUNK_CAP / 3 chars (at most 3 UTF-8 bytes per BMP code unit; split avoids surrogate pair breaks)
  const step = Math.floor(OUTPUT_CHUNK_CAP / 4);
  for (let offset = 0; offset < data.length; ) {
    let end = Math.min(data.length, offset + step);
    if (end < data.length) {
      const code = data.charCodeAt(end - 1);
      if (code >= 0xd800 && code <= 0xdbff) end -= 1;
    }
    sendTo(win, "terminal:output", { id, data: data.slice(offset, end) });
    offset = end;
  }
}

export function registerTerminalPanelIpc(options: {
  getWindow: () => Electron.BrowserWindow | null;

  isTrustedCwd: (cwd: string) => Promise<boolean>;
   
  getTrustedRoot: () => string | null;
}): void {
  wrapIpcHandler("terminal:profiles", () => {
    return detectProfiles();
  });

  wrapIpcHandler("terminal:create", async (_e, args: unknown) => {
    const input = (args ?? {}) as {
      cwd?: unknown;
      cols?: unknown;
      rows?: unknown;
      shellPath?: unknown;
      args?: unknown;
    };
    const defaultHome = resolve(homedir());
    const hasExplicitCwd = typeof input.cwd === "string" && input.cwd.trim().length > 0;
    const requested = hasExplicitCwd ? (input.cwd as string) : defaultHome;
    const cwd = resolve(isAbsolute(requested) ? requested : resolve(defaultHome, requested));
    const trusted = options.getTrustedRoot();
    const contained = trusted ? (() => {
      const resolvedTrusted = resolve(trusted);
      const lhs = process.platform === "win32" ? resolvedTrusted.toLowerCase() : resolvedTrusted;
      const rhs = process.platform === "win32" ? cwd.toLowerCase() : cwd;
      const rel = relative(lhs, rhs);
      return !rel.startsWith("..") && !isAbsolute(rel);
    })() : false;
    if (hasExplicitCwd && !contained && !(await options.isTrustedCwd(cwd))) {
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
      env: scrubTerminalEnv(process.env),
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

  wrapIpcHandler("terminal:attachAgentPty", (_e, args: unknown) => {
    const input = (args ?? {}) as { id?: unknown };
    const id = String(input.id ?? "").trim();
    if (!id) return { found: false };
    const entry = getManagedTerminal(id);
    if (!entry) return { found: false };
    if (!entry.exited && !attachedAgentUnsubs.has(id)) {
      const unsub = subscribeManagedTerminal(
        id,
        (chunk) => sendOutput(options.getWindow, id, chunk),
        (code) => {
          attachedAgentUnsubs.delete(id);
          sendTo(options.getWindow(), "terminal:exit", { id, code });
        },
      );
      attachedAgentUnsubs.set(id, unsub);
    }
    return {
      found: true,
      id: entry.id,
      pid: entry.pid,
      cwd: entry.cwd,
      shell: entry.shell,
      title: entry.title,
      exited: entry.exited,
      exitCode: entry.exitCode,
      buffer: entry.buffer,
    };
  });

  wrapIpcHandler("terminal:input", (_e, args: unknown) => {
    const input = (args ?? {}) as { id?: unknown; data?: unknown };
    const id = String(input.id ?? "");
    const data = String(input.data ?? "");
    if (Buffer.byteLength(data, "utf8") > MAX_INPUT_BYTES) {
      throw new Error(`terminal: input exceeds max size (${MAX_INPUT_BYTES} bytes)`);
    }
    const session = sessions.get(id);
    if (session) {
      session.pty.write(data);
      return { ok: true };
    }
    const managed = getManagedTerminal(id);
    if (managed) {
      managed.write(data);
      return { ok: true };
    }
    throw new Error(`terminal: unknown session ${id}`);
  });

  wrapIpcHandler("terminal:resize", (_e, args: unknown) => {
    const input = (args ?? {}) as { id?: unknown; cols?: unknown; rows?: unknown };
    const id = String(input.id ?? "");
    const session = sessions.get(id);
    if (!session) {
      if (getManagedTerminal(id)) return { ok: true };
      throw new Error(`terminal: unknown session ${id}`);
    }
    session.cols = terminalDimension(input.cols, session.cols, 500);
    session.rows = terminalDimension(input.rows, session.rows, 200);
    session.pty.resize(session.cols, session.rows);
    return { ok: true };
  });

  wrapIpcHandler("terminal:kill", (_e, args: unknown) => {
    const input = (args ?? {}) as { id?: unknown };
    const id = String(input.id ?? "");
    const unsub = attachedAgentUnsubs.get(id);
    if (unsub) {
      unsub();
      attachedAgentUnsubs.delete(id);
    }
    const session = sessions.get(id);
    if (session) {
      sessions.delete(session.id);
      try {
        session.pty.kill();
      } catch {
        // process may already have exited
      }
      return { ok: true };
    }
    if (killManagedTerminal(id)) {
      return { ok: true };
    }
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
