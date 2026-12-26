/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { resolveActiveCwd, resolveToolPath } from "../../fs/workspace/paths";
import { registerGuardedTool } from "../../common/toolSafety";
import {
  listMonitors,
  readMonitorEvents,
  startMonitor,
  stopMonitor,
  stopSessionMonitors,
} from "./monitor";

function getSessionId(ctx?: unknown): string {
  const c = ctx as { sessionManager?: { getSessionId?: () => string }; sessionId?: string } | undefined;
  return c?.sessionManager?.getSessionId?.() || c?.sessionId || "default";
}

export function registerMonitorTool(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "monitor",
    label: "Monitor background command output",
    description:
      "Run a long-running background command and feed new matching output lines back into this turn. " +
      "Actions: start (launch command + pattern), poll (read new events after cursor), stop (kill command), list (show monitors).",
    access: "exec",
    timeoutMs: 20_000,
    parameters: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["start", "poll", "stop", "list"],
          description: "Monitor action to perform",
        },
        id: { type: "string", description: "Monitor ID (for poll/stop)" },
        command: { type: "string", description: "Command line to run in background (action=start)" },
        cwd: { type: "string", description: "Working directory (defaults to workspace root)" },
        label: { type: "string", description: "Short human-readable monitor label" },
        pattern: { type: "string", description: "Text or regex pattern to match output lines (omit to emit every line)" },
        regex: { type: "boolean", description: "Treat pattern as a JavaScript regex (default false = case-insensitive text)" },
        maxEvents: { type: "number", description: "Max matched events before stopping (default 50, max 200)" },
        maxDurationMs: { type: "number", description: "Max monitor lifetime in ms (default 300000)" },
        idleTimeoutMs: { type: "number", description: "Stop when no output arrives for this many ms (default 60000)" },
        pollIntervalMs: { type: "number", description: "Log scan interval in ms (default 250)" },
        afterSeq: { type: "number", description: "For action=poll: return events with seq greater than this value" },
        stopAll: { type: "boolean", description: "For action=stop: stop all monitors in this session" },
      },
      required: ["action"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const action = String(params.action ?? "").trim();
      const sessionId = getSessionId(ctx);

      if (action === "start") {
        const cwd = resolveToolPath(resolveActiveCwd(baseCwd, ctx), params.cwd);
        const snapshot = startMonitor({
          command: String(params.command ?? ""),
          cwd,
          sessionId,
          label: typeof params.label === "string" ? params.label : undefined,
          pattern: typeof params.pattern === "string" ? params.pattern : undefined,
          regex: params.regex === true,
          maxEvents: typeof params.maxEvents === "number" ? params.maxEvents : undefined,
          maxDurationMs: typeof params.maxDurationMs === "number" ? params.maxDurationMs : undefined,
          idleTimeoutMs: typeof params.idleTimeoutMs === "number" ? params.idleTimeoutMs : undefined,
          pollIntervalMs: typeof params.pollIntervalMs === "number" ? params.pollIntervalMs : undefined,
        });
        return {
          content: [
            {
              type: "text",
              text: `Started monitor ${snapshot.id} (${snapshot.label}, pid=${snapshot.pid ?? "?"}). New matching lines are delivered as reactive signals; use monitor poll id=${snapshot.id} to read events.`,
            },
          ],
          details: { ok: true, monitor: snapshot },
        };
      }

      if (action === "poll") {
        const id = String(params.id ?? "").trim();
        if (!id) throw new Error("id is required for action=poll.");
        const result = readMonitorEvents(id, typeof params.afterSeq === "number" ? params.afterSeq : undefined);
        if (!result) throw new Error(`Monitor not found: ${id}`);
        const text =
          result.events.length > 0
            ? result.events.map((e) => `#${e.seq} ${e.line}`).join("\n")
            : `(no new events; status=${result.monitor.status})`;
        return {
          content: [{ type: "text", text }],
          details: { ok: true, monitor: result.monitor, events: result.events },
        };
      }

      if (action === "stop") {
        const stopAll = params.stopAll === true;
        if (stopAll) {
          const stopped = stopSessionMonitors(sessionId, "Stopped by request.");
          return {
            content: [{ type: "text", text: `Stopped ${stopped} monitor(s).` }],
            details: { ok: true, stopped },
          };
        }
        const id = String(params.id ?? "").trim();
        if (!id) throw new Error("id is required for action=stop (or set stopAll=true).");
        const snapshot = stopMonitor(id);
        if (!snapshot) throw new Error(`Monitor not found: ${id}`);
        return {
          content: [{ type: "text", text: `Stopped monitor ${id} (status=${snapshot.status}).` }],
          details: { ok: true, monitor: snapshot },
        };
      }

      if (action === "list") {
        const monitors = listMonitors(sessionId);
        return {
          content: [
            {
              type: "text",
              text: monitors.length
                ? JSON.stringify(
                    monitors.map((m) => ({
                      id: m.id,
                      label: m.label,
                      status: m.status,
                      totalEvents: m.totalEvents,
                      exitCode: m.exitCode,
                    })),
                    null,
                    2,
                  )
                : "No monitors in this session.",
            },
          ],
          details: { ok: true, count: monitors.length, monitors },
        };
      }

      throw new Error(`Unknown monitor action: ${action || "(empty)"}. Use start, poll, stop, or list.`);
    },
  });

  const stopForSession = (ctx?: unknown) => {
    stopSessionMonitors(getSessionId(ctx), "Turn ended.");
  };
  const api = ninsorAgent as unknown as { on?: ExtensionAPI["on"] };
  if (typeof api.on === "function") {
    ninsorAgent.on("agent_end", (_event, ctx) => {
      stopForSession(ctx);
    });
    ninsorAgent.on("session_shutdown", (_event, ctx) => {
      stopForSession(ctx);
    });
  }
}
