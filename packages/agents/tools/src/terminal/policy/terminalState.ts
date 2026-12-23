/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { listManagedTerminals } from "../pty/ptyStore";

export interface ActiveTerminalSummary {
  id: string;
  title: string;
  cwd: string;
  pid?: number;
  exited: boolean;
  exitCode: number | null;
  lastLine: string;
}

/**
 * Mirrors VS Code Copilot Chat `TerminalStatePromptElement` (`terminalState.tsx`):
 * exposes live PTY sessions & background jobs so the agent never spawns duplicate servers.
 */
export function getLiveTerminalStateSummary(): ActiveTerminalSummary[] {
  const entries = listManagedTerminals();
  return entries.slice(-8).map((entry) => {
    const lines = entry.buffer.trimEnd().split(/\r?\n/).filter((l) => l.trim().length > 0);
    const lastLine = lines.length > 0 ? lines[lines.length - 1]!.slice(0, 140) : "";
    return {
      id: entry.id,
      title: entry.title,
      cwd: entry.cwd,
      pid: entry.pid,
      exited: entry.exited,
      exitCode: entry.exitCode,
      lastLine,
    };
  });
}

export function formatLiveTerminalStateBlock(): string {
  const terminals = getLiveTerminalStateSummary();
  if (terminals.length === 0) return "";
  const rows = terminals.map((t) => {
    const status = t.exited ? `exited(${t.exitCode ?? "?"})` : `running(pid=${t.pid ?? "?"})`;
    const tail = t.lastLine ? ` | tail: ${t.lastLine}` : "";
    return `- [${t.id}] ${t.title} | cwd=${t.cwd} | ${status}${tail}`;
  });
  return `<terminals>\n${rows.join("\n")}\n</terminals>`;
}
