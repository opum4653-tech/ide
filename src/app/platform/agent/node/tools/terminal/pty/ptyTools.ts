/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { getAgentRuntimeConfig } from "../../../host/core/agentRuntimeConfig";
import { resolveActiveCwd, resolveToolPath } from "../../fs/workspace/paths";
import { registerGuardedTool } from "../../common/toolSafety";
import {
  getManagedTerminal,
  killManagedTerminal,
  listManagedTerminals,
  spawnManagedTerminal,
} from "./ptyStore";
import { detectInteractivePromptStall, distillTerminalOutput } from "../../../../common/tools/terminal/output/outputDistiller";
import { checkForegroundTimeoutPolicy } from "../../../../common/tools/terminal/policy/timeoutPolicy";

function formatCapturedOutput(raw: string, exited: boolean, maxChars: number): {
  text: string;
  stall: ReturnType<typeof detectInteractivePromptStall>;
} {
  const distilled = distillTerminalOutput(raw, { maxChars });
  const stall = !exited ? detectInteractivePromptStall(raw) : { stalled: false };
  if (!stall.stalled) {
    return { text: distilled, stall };
  }
  const notice = `[Interactive Prompt Stall Detected: kind=${stall.promptKind ?? "prompt"} line=${JSON.stringify(stall.matchedLine ?? "")}. Respond via \`ptySend\` or abort cleanly via \`ptyKill\`.]`;
  return { text: `${distilled}\n\n${notice}`.trim(), stall };
}

export function registerPtyTools(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "ptySpawn",
    label: "Spawn interactive terminal",
    description:
      process.platform === "win32"
        ? "Spawn a persistent interactive PowerShell/PTY session that stays alive across turns (use ';' to chain commands and $env:VAR for environment variables)."
        : "Spawn a persistent interactive shell/PTY session that stays alive across turns (use '&&' or ';' cleanly; avoid 'set -euo pipefail').",
    access: "exec",
    parameters: {
      type: "object",
      properties: {
        shell: { type: "string", description: "Optional shell executable (defaults to OS shell)" },
        cwd: { type: "string", description: "Working directory (defaults to workspace root)" },
        title: { type: "string", description: "Optional label for this session" },
      },
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const cwd = resolveToolPath(activeCwd, params.cwd);
      const usePty = !getAgentRuntimeConfig().legacyTerminalTool;
      const entry = spawnManagedTerminal({
        cwd,
        workspaceRoot: activeCwd,
        shell: typeof params.shell === "string" ? params.shell : undefined,
        title: typeof params.title === "string" ? params.title : undefined,
        usePty,
      });
      await new Promise((r) => setTimeout(r, 150));
      return {
        content: [{ type: "text", text: `Spawned session ${entry.id} (pid=${entry.pid ?? "?"}, cwd=${entry.cwd})` }],
        details: { ok: true, id: entry.id, pid: entry.pid, cwd: entry.cwd, shell: entry.shell },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "ptySend",
    label: "Send input to terminal",
    description: "Send command text, newlines, or control sequences (e.g. '\\u0003' for Ctrl+C) to a running PTY session.",
    access: "exec",
    parameters: {
      type: "object",
      properties: {
        id: { type: "string", description: "Session ID returned by ptySpawn" },
        input: { type: "string", description: "Input text to write" },
        appendNewline: { type: "boolean", description: "Append newline automatically (default true)" },
        waitMs: { type: "number", description: "Optional wait in ms before capturing output (default 350)" },
      },
      required: ["id", "input"],
    },
    execute: async (_id, params) => {
      const id = String(params.id);
      const entry = getManagedTerminal(id);
      if (!entry) throw new Error(`Terminal session not found: ${id}`);
      const raw = String(params.input);
      const waitMs = Math.max(0, Math.min(10_000, Number(params.waitMs ?? 350)));
      const policyRejection = checkForegroundTimeoutPolicy({
        command: raw,
        timeoutSeconds: waitMs / 1000,
      });
      if (policyRejection) {
        throw new Error(policyRejection);
      }
      const appendNewline = params.appendNewline === undefined ? true : Boolean(params.appendNewline);
      entry.write(appendNewline && !raw.endsWith("\n") && !raw.endsWith("\r") ? `${raw}\r\n` : raw);
      if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
      const { text: tail, stall } = formatCapturedOutput(entry.buffer, entry.exited, 8_000);
      return {
        content: [{ type: "text", text: tail || "(sent; no buffered output yet)" }],
        details: {
          ok: true,
          id,
          exited: entry.exited,
          exitCode: entry.exitCode,
          ...(stall.stalled ? { stalledPrompt: stall.promptKind, stalledLine: stall.matchedLine } : {}),
        },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "ptyRead",
    label: "Read terminal output",
    description: "Read recent buffered stdout/stderr output from an interactive PTY session.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        id: { type: "string", description: "Session ID" },
        tailChars: { type: "number", description: "Max trailing characters to return (default 12000)" },
      },
      required: ["id"],
    },
    execute: async (_id, params) => {
      const entry = getManagedTerminal(String(params.id));
      if (!entry) throw new Error(`Terminal session not found: ${String(params.id)}`);
      const limit = Math.max(100, Math.min(65_536, Number(params.tailChars ?? 12_000)));
      const { text, stall } = formatCapturedOutput(entry.buffer, entry.exited, limit);
      return {
        content: [{ type: "text", text: text || "(no output captured yet)" }],
        details: {
          ok: true,
          id: entry.id,
          exited: entry.exited,
          exitCode: entry.exitCode,
          length: text.length,
          ...(stall.stalled ? { stalledPrompt: stall.promptKind, stalledLine: stall.matchedLine } : {}),
        },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "ptyList",
    label: "List terminal sessions",
    description: "List active and exited managed PTY terminal sessions and PIDs.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {},
    },
    execute: async () => {
      const items = listManagedTerminals().map((t) => ({
        id: t.id,
        title: t.title,
        pid: t.pid,
        cwd: t.cwd,
        exited: t.exited,
        exitCode: t.exitCode,
        createdAt: t.createdAt,
      }));
      return {
        content: [{ type: "text", text: items.length ? JSON.stringify(items, null, 2) : "No active terminal sessions." }],
        details: { ok: true, count: items.length, sessions: items },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "ptyKill",
    label: "Close terminal session",
    description: "Terminate and remove a managed interactive PTY session.",
    access: "exec",
    parameters: {
      type: "object",
      properties: {
        id: { type: "string", description: "Session ID to terminate" },
      },
      required: ["id"],
    },
    execute: async (_id, params) => {
      const id = String(params.id);
      const removed = killManagedTerminal(id);
      if (!removed) throw new Error(`Terminal session not found: ${id}`);
      return {
        content: [{ type: "text", text: `Closed terminal session ${id}` }],
        details: { ok: true, id },
      };
    },
  });
}
