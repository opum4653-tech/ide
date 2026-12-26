/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { execFile } from "node:child_process";
import net from "node:net";
import { resolveActiveCwd, resolveToolPath } from "../../fs/workspace/paths";
import { registerGuardedTool } from "../../common/toolSafety";
import { getManagedTerminal, spawnManagedTerminal } from "./ptyStore";

const SECRET_ENV_KEY_RE = /(KEY|TOKEN|SECRET|PASSWORD|PASS|AUTH|CREDENTIAL|COOKIE|PRIVATE)/i;

function execCommandText(cmd: string, args: readonly string[], timeoutMs = 15_000): Promise<string> {
  return new Promise((resolvePromise, rejectPromise) => {
    execFile(cmd, [...args], { timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      if (err) {
        rejectPromise(new Error(stderr.trim() || stdout.trim() || err.message));
        return;
      }
      resolvePromise(stdout.trimEnd());
    });
  });
}

function probePortOpen(port: number, host = "127.0.0.1"): Promise<boolean> {
  return new Promise((resolvePromise) => {
    const socket = net.createConnection({ port, host });
    socket.setTimeout(600);
    socket.once("connect", () => {
      socket.destroy();
      resolvePromise(true);
    });
    socket.once("timeout", () => {
      socket.destroy();
      resolvePromise(false);
    });
    socket.once("error", () => {
      socket.destroy();
      resolvePromise(false);
    });
  });
}

export function registerProcAndEnvTools(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "procList",
    label: "List running processes",
    description: "List running OS processes filtered by optional process name substring.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        filter: { type: "string", description: "Optional case-insensitive process/command filter" },
        limit: { type: "number", description: "Max rows to return (default 50)" },
      },
    },
    execute: async (_id, params) => {
      const filter = typeof params.filter === "string" ? params.filter.trim().toLowerCase() : "";
      const limit = Math.max(1, Math.min(200, Number(params.limit ?? 50)));
      const raw =
        process.platform === "win32"
          ? await execCommandText("tasklist", ["/FO", "CSV", "/NH"])
          : await execCommandText("ps", ["-eo", "pid,ppid,comm,args"]);
      const lines = raw
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => Boolean(l) && (!filter || l.toLowerCase().includes(filter)))
        .slice(0, limit);
      return {
        content: [{ type: "text", text: lines.join("\n") || "(no matching processes)" }],
        details: { ok: true, count: lines.length },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "procKill",
    label: "Terminate process PID",
    description: "Terminate a running process by numeric PID cleanly.",
    access: "destructive",
    parameters: {
      type: "object",
      properties: {
        pid: { type: "number", description: "Target process ID" },
        force: { type: "boolean", description: "Force kill (SIGKILL / /F)" },
      },
      required: ["pid"],
    },
    execute: async (_id, params) => {
      const pid = Number(params.pid);
      if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) {
        throw new Error(`Refused invalid or self PID: ${String(params.pid)}`);
      }
      if (process.platform === "win32") {
        await execCommandText("taskkill", ["/PID", String(pid), ...(params.force ? ["/F"] : [])]);
      } else {
        process.kill(pid, params.force ? "SIGKILL" : "SIGTERM");
      }
      return {
        content: [{ type: "text", text: `Terminated PID ${pid}` }],
        details: { ok: true, pid },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "portCheck",
    label: "Check listening ports",
    description: "Check whether a specific TCP port is open or list listening local ports and owning PIDs.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        port: { type: "number", description: "Optional specific port number to inspect" },
      },
    },
    execute: async (_id, params) => {
      const port = typeof params.port === "number" ? Math.floor(params.port) : undefined;
      if (port !== undefined) {
        const open = await probePortOpen(port);
        return {
          content: [{ type: "text", text: `Port ${port} on 127.0.0.1 is ${open ? "LISTENING" : "closed"}.` }],
          details: { ok: true, port, open },
        };
      }
      const out =
        process.platform === "win32"
          ? await execCommandText("netstat", ["-ano", "-p", "TCP"])
          : await execCommandText("ss", ["-ltnp"]).catch(() => execCommandText("lsof", ["-iTCP", "-sTCP:LISTEN", "-nP"]));
      const listening = out
        .split(/\r?\n/)
        .filter((l) => /LISTEN/i.test(l))
        .slice(0, 80);
      return {
        content: [{ type: "text", text: listening.join("\n") || "(no listening TCP sockets)" }],
        details: { ok: true, count: listening.length },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "envRead",
    label: "Inspect environment",
    description: "Inspect process environment variables with automatic masking of secrets, keys, and tokens.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        prefix: { type: "string", description: "Optional variable name prefix/substring filter" },
      },
    },
    execute: async (_id, params) => {
      const filter = typeof params.prefix === "string" ? params.prefix.trim().toLowerCase() : "";
      const entries = Object.entries(process.env)
        .filter(([k]) => !filter || k.toLowerCase().includes(filter))
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => {
          const val = v ?? "";
          const masked = SECRET_ENV_KEY_RE.test(k) ? (val ? `***(${val.length} chars)` : "") : val;
          return `${k}=${masked}`;
        });
      return {
        content: [{ type: "text", text: entries.join("\n") || "(no matching env vars)" }],
        details: { ok: true, count: entries.length },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "bgStart",
    label: "Start background server",
    description: "Start a long-running background process (e.g. dev server) and optionally wait for a port or log pattern.",
    access: "exec",
    timeoutMs: 60_000,
    parameters: {
      type: "object",
      properties: {
        command: { type: "string", description: "Command line to launch" },
        cwd: { type: "string", description: "Working directory (defaults to workspace root)" },
        waitPort: { type: "number", description: "Optional TCP port to wait until listening" },
        waitPattern: { type: "string", description: "Optional regex text in stdout to wait for" },
        waitTimeoutMs: { type: "number", description: "Max wait ms for readiness (default 15000)" },
      },
      required: ["command"],
    },
    execute: async (_id, params, signal, _onUpdate, ctx) => {
      const cwd = resolveToolPath(resolveActiveCwd(baseCwd, ctx), params.cwd);
      const command = String(params.command).trim();
      if (!command) throw new Error("Command cannot be empty.");
      const entry = spawnManagedTerminal({
        cwd,
        shell: command,
        title: command.slice(0, 60),
        usePty: false,
        shellExecute: true,
      });

      const waitPort = typeof params.waitPort === "number" ? params.waitPort : undefined;
      const waitPattern = typeof params.waitPattern === "string" && params.waitPattern ? new RegExp(params.waitPattern) : undefined;
      const waitTimeoutMs = Math.max(500, Math.min(45_000, Number(params.waitTimeoutMs ?? 15_000)));
      const deadline = Date.now() + waitTimeoutMs;
      let ready = !waitPort && !waitPattern;

      while (!ready && Date.now() < deadline && !signal?.aborted && !entry.exited) {
        if (waitPattern && waitPattern.test(entry.buffer)) {
          ready = true;
          break;
        }
        if (waitPort && (await probePortOpen(waitPort))) {
          ready = true;
          break;
        }
        await new Promise((r) => setTimeout(r, 250));
      }
      if (!ready && waitPattern && waitPattern.test(entry.buffer)) {
        ready = true;
      }

      return {
        content: [
          {
            type: "text",
            text: `Background job ${entry.id} (pid=${entry.pid ?? "?"}, ready=${ready}, exited=${entry.exited}):\n${entry.buffer.slice(-4000)}`,
          },
        ],
        details: { ok: true, id: entry.id, pid: entry.pid, ready, exited: entry.exited },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "bgLogs",
    label: "Tail background logs",
    description: "Read trailing output logs from a background server started with bgStart.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        id: { type: "string", description: "Background job session ID" },
        tailLines: { type: "number", description: "Max trailing lines (default 100)" },
      },
      required: ["id"],
    },
    execute: async (_id, params) => {
      const entry = getManagedTerminal(String(params.id));
      if (!entry) throw new Error(`Background job not found: ${String(params.id)}`);
      const limit = Math.max(1, Math.min(1000, Number(params.tailLines ?? 100)));
      const lines = entry.buffer.split(/\r?\n/);
      const tail = lines.slice(-limit).join("\n");
      return {
        content: [{ type: "text", text: tail || "(no log output yet)" }],
        details: { ok: true, id: entry.id, exited: entry.exited, exitCode: entry.exitCode },
      };
    },
  });
}
