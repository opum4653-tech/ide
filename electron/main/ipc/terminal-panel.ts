 












import { randomUUID } from "node:crypto";
import { isAbsolute, relative, resolve } from "node:path";

import { ipcMain, type BrowserWindow } from "electron";
import { spawn as spawnPty, type IPty } from "node-pty";

interface TerminalSession {
  id: string;
  cwd: string;
  cols: number;
  rows: number;
  pty: IPty;
}

const sessions = new Map<string, TerminalSession>();

const MAX_SESSIONS = 8;
const OUTPUT_CHUNK_CAP = 8 * 1024;  

function shellCommand(): { file: string; args: string[] } {
  if (process.platform === "win32") return { file: "powershell.exe", args: ["-NoLogo"] };
  const shell = process.env.SHELL || "/bin/bash";
  return { file: shell, args: ["-i"] };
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
  ipcMain.handle("terminal:create", async (_e, args: unknown) => {
    const input = (args ?? {}) as { cwd?: unknown; cols?: unknown; rows?: unknown };
    const requested = typeof input.cwd === "string" && input.cwd.trim() ? input.cwd : options.getTrustedRoot() ?? "";
    if (!requested) throw new Error("terminal: cwd is required (no trusted workspace)");
    const cwd = resolve(isAbsolute(requested) ? requested : resolve(process.cwd(), requested));
    const trusted = options.getTrustedRoot();
     
    const contained = trusted ? (() => {
      const rel = relative(trusted, cwd);
      return !rel.startsWith("..") && !isAbsolute(rel);
    })() : false;
    if (!contained && !(await options.isTrustedCwd(cwd))) {
      throw new Error(`terminal: cwd is not a trusted workspace (grant folder trust first): ${cwd}`);
    }
    if (sessions.size >= MAX_SESSIONS) {
      throw new Error(`terminal: too many sessions (max ${MAX_SESSIONS})`);
    }
    const { file, args: shellArgs } = shellCommand();
    const cols = terminalDimension(input.cols, 120, 500);
    const rows = terminalDimension(input.rows, 30, 200);
    const pty = spawnPty(file, shellArgs, {
      cwd,
      env: { ...process.env, TERM: "xterm-256color" },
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

    return { id, pid: pty.pid, cwd, shell: file };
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
