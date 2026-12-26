/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { exec } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { getBrainController } from "../../../brain";
import { resolveToolPath } from "../../fs/workspace/paths";
import { getManagedTerminal } from "../../terminal/pty/ptyStore";
import { registerGuardedTool } from "../../common/toolSafety";

const execAsync = promisify(exec);

export type WatchKind = "command" | "http" | "bgJob";
export type WatchState = "watching" | "matched" | "failed" | "timed_out" | "cancelled";

export interface WatchSnapshot {
  watchId: string;
  taskId?: string;
  sessionId: string;
  threadId: string;
  kind: WatchKind;
  label: string;
  cwd: string;
  status: WatchState;
  checksDone: number;
  maxChecks: number;
  intervalSeconds: number;
  lastExitCode?: number | null;
  lastHttpStatus?: number | null;
  lastOutputTail: string;
  reason?: string;
  startedAt: number;
  updatedAt: number;
  finishedAt?: number;
}

export interface WatchControllerBridge {
  launchTask: (input: {
    sessionId: string;
    threadId?: string;
    kind: string;
    title: string;
    payload?: unknown;
    run: (signal: AbortSignal) => Promise<unknown>;
  }) => Promise<{ taskId: string }>;
  cancelTask: (taskId: string) => Promise<boolean>;
  notifyWatchUpdate: (threadId: string, label: string, status: WatchState, summary: string) => Promise<void>;
}

const activeWatches = new Map<string, { snapshot: WatchSnapshot; controller: AbortController }>();
let bridgeOverrideForTest: WatchControllerBridge | null = null;
let commandRunnerOverrideForTest: ((cmd: string, cwd: string) => Promise<{ exitCode: number; output: string }>) | null = null;
let fetchOverrideForTest: typeof fetch | null = null;

export function __setWatchTestingHooksForTest(hooks: {
  bridge?: WatchControllerBridge | null;
  runCommand?: ((cmd: string, cwd: string) => Promise<{ exitCode: number; output: string }>) | null;
  fetchImpl?: typeof fetch | null;
}): void {
  if ("bridge" in hooks) bridgeOverrideForTest = hooks.bridge ?? null;
  if ("runCommand" in hooks) commandRunnerOverrideForTest = hooks.runCommand ?? null;
  if ("fetchImpl" in hooks) fetchOverrideForTest = hooks.fetchImpl ?? null;
  if (!hooks.bridge && !hooks.runCommand && !hooks.fetchImpl) {
    for (const entry of activeWatches.values()) entry.controller.abort();
    activeWatches.clear();
  }
}

export function disposeSessionWatches(sessionId: string): void {
  for (const entry of activeWatches.values()) {
    if (entry.snapshot.sessionId === sessionId) {
      entry.snapshot.status = "cancelled";
      entry.snapshot.finishedAt = Date.now();
      entry.controller.abort();
    }
  }
}

function resolveWatchBridge(): WatchControllerBridge {
  if (bridgeOverrideForTest) return bridgeOverrideForTest;
  const brain = getBrainController();
  if (brain) {
    return {
      launchTask: (input) => brain.backgroundTasks.launchTask(input),
      cancelTask: (taskId) => brain.backgroundTasks.cancelTask(taskId),
      notifyWatchUpdate: (threadId, label, status, summary) =>
        brain.notifyWatchUpdate(threadId, label, status, summary),
    };
  }
  return {
    launchTask: async (input) => {
      const controller = new AbortController();
      void input.run(controller.signal).catch(() => undefined);
      return { taskId: `local-${randomUUID().slice(0, 8)}` };
    },
    cancelTask: async () => true,
    notifyWatchUpdate: async () => undefined,
  };
}

function getSessionId(ctx?: unknown): string {
  const c = ctx as { sessionManager?: { getSessionId?: () => string }; sessionId?: string } | undefined;
  return c?.sessionManager?.getSessionId?.() || c?.sessionId || "default";
}

function sleepAbortable(ms: number, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  return new Promise((resolveDone) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolveDone(false);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolveDone(true);
    }, ms);
    timer.unref?.();
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

async function runCheckCommand(command: string, cwd: string): Promise<{ exitCode: number; output: string }> {
  if (commandRunnerOverrideForTest) return commandRunnerOverrideForTest(command, cwd);
  try {
    const { stdout, stderr } = await execAsync(command, {
      cwd,
      timeout: 25_000,
      maxBuffer: 512 * 1024,
      windowsHide: true,
    });
    const combined = [stdout, stderr].filter(Boolean).join("\n").trim();
    return { exitCode: 0, output: combined.slice(-4000) };
  } catch (err) {
    const e = err as { code?: unknown; stdout?: unknown; stderr?: unknown; message?: unknown };
    const exitCode = typeof e.code === "number" ? e.code : 1;
    const out = [
      typeof e.stdout === "string" ? e.stdout : "",
      typeof e.stderr === "string" ? e.stderr : "",
      typeof e.message === "string" ? e.message : String(err),
    ]
      .filter(Boolean)
      .join("\n")
      .trim();
    return { exitCode, output: out.slice(-4000) };
  }
}

export function registerWatchTools(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "watchStart",
    label: "Start post-action CI/build/service monitor",
    description:
      "Start an asynchronous monitor after a git push, CI trigger, Docker build/deploy, or server startup. Polls a CLI command (e.g. CI status, container logs, remote check), HTTP health URL, or bgStart job until completion/failure/timeout and wakes this thread reactively via Brain SignalLane.",
    access: "exec",
    timeoutMs: 30_000,
    parameters: {
      type: "object",
      properties: {
        kind: {
          type: "string",
          enum: ["command", "http", "bgJob"],
          description: "Monitor target kind: 'command' (CI/Docker/SSH CLI check), 'http' (health endpoint), or 'bgJob' (existing bgStart job ID)",
        },
        label: { type: "string", description: "Short human-readable monitor title, e.g. 'CI deploy workflow' or 'API container health'" },
        command: { type: "string", description: "CLI check command for kind='command' (e.g. 'gh run list --limit 1 --json status,conclusion')" },
        url: { type: "string", description: "Target HTTP/HTTPS URL for kind='http'" },
        jobId: { type: "string", description: "Background job ID from bgStart for kind='bgJob'" },
        expectedHttpStatus: { type: "number", description: "Expected HTTP status for kind='http' (default 200)" },
        completePattern: { type: "string", description: "Optional regex indicating target build/deploy succeeded or reached desired state" },
        failPattern: { type: "string", description: "Optional regex indicating build/CI/service failure" },
        intervalSeconds: { type: "number", description: "Polling interval in seconds (default 15, min 5, max 300)" },
        maxChecks: { type: "number", description: "Maximum polling iterations (default 30, min 1, max 120)" },
        timeoutSeconds: { type: "number", description: "Overall watch timeout in seconds (default 900, min 15, max 3600)" },
        cwd: { type: "string", description: "Working directory for command checks" },
      },
      required: ["kind", "label"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const kind = String(params.kind ?? "").trim() as WatchKind;
      const label = String(params.label ?? "").trim() || "Background monitor";
      const command = typeof params.command === "string" ? params.command.trim() : "";
      const url = typeof params.url === "string" ? params.url.trim() : "";
      const jobId = typeof params.jobId === "string" ? params.jobId.trim() : "";
      const expectedHttpStatus = typeof params.expectedHttpStatus === "number" ? params.expectedHttpStatus : 200;
      const completeRe = typeof params.completePattern === "string" && params.completePattern ? new RegExp(params.completePattern, "i") : null;
      const failRe = typeof params.failPattern === "string" && params.failPattern ? new RegExp(params.failPattern, "i") : null;

      if (kind === "command" && !command) throw new Error("command is required when kind='command'.");
      if (kind === "http" && !/^https?:\/\//i.test(url)) throw new Error("A valid http/https url is required when kind='http'.");
      if (kind === "bgJob" && !jobId) throw new Error("jobId is required when kind='bgJob'.");

      const intervalSeconds = Math.max(5, Math.min(300, Number(params.intervalSeconds ?? 15)));
      const maxChecks = Math.max(1, Math.min(120, Math.floor(Number(params.maxChecks ?? 30))));
      const timeoutSeconds = Math.max(15, Math.min(3600, Number(params.timeoutSeconds ?? 900)));
      const sessionId = getSessionId(ctx);
      const threadId = sessionId;
      const rawCtxCwd = (ctx as { cwd?: string } | undefined)?.cwd;
      const runtimeBase = typeof rawCtxCwd === "string" && rawCtxCwd.trim() ? rawCtxCwd.trim() : baseCwd;
      const effectiveCwd = resolveToolPath(runtimeBase, typeof params.cwd === "string" ? params.cwd : undefined);

      const watchId = `watch-${randomUUID().slice(0, 8)}`;
      const localAbort = new AbortController();
      const now = Date.now();
      const snapshot: WatchSnapshot = {
        watchId,
        sessionId,
        threadId,
        kind,
        label,
        cwd: effectiveCwd,
        status: "watching",
        checksDone: 0,
        maxChecks,
        intervalSeconds,
        lastOutputTail: "",
        startedAt: now,
        updatedAt: now,
      };
      activeWatches.set(watchId, { snapshot, controller: localAbort });

      const bridge = resolveWatchBridge();
      const launched = await bridge.launchTask({
        sessionId,
        threadId,
        kind: `watch:${kind}`,
        title: label,
        payload: { watchId, kind, intervalSeconds, maxChecks },
        run: async (taskSignal) => {
          const mergedAbort = new AbortController();
          const forwardAbort = () => mergedAbort.abort();
          taskSignal.addEventListener("abort", forwardAbort, { once: true });
          localAbort.signal.addEventListener("abort", forwardAbort, { once: true });
          const deadline = Date.now() + timeoutSeconds * 1000;

          try {
            while (!mergedAbort.signal.aborted && snapshot.checksDone < maxChecks && Date.now() < deadline) {
              snapshot.checksDone += 1;
              snapshot.updatedAt = Date.now();

              if (kind === "command") {
                const res = await runCheckCommand(command, effectiveCwd);
                snapshot.lastExitCode = res.exitCode;
                snapshot.lastOutputTail = res.output;
                if (failRe && failRe.test(res.output)) {
                  snapshot.status = "failed";
                  snapshot.reason = "Matched failPattern in command output.";
                  break;
                }
                if (completeRe && completeRe.test(res.output)) {
                  snapshot.status = "matched";
                  snapshot.reason = "Matched completePattern in command output.";
                  break;
                }
                if (!completeRe && !failRe && res.exitCode !== 0) {
                  snapshot.status = "failed";
                  snapshot.reason = `Check command exited with code ${res.exitCode}.`;
                  break;
                }
              } else if (kind === "http") {
                const f = fetchOverrideForTest ?? fetch;
                try {
                  const resp = await f(url, { signal: AbortSignal.timeout(15_000) });
                  const text = (await resp.text()).slice(-4000);
                  snapshot.lastHttpStatus = resp.status;
                  snapshot.lastOutputTail = text;
                  if (failRe && failRe.test(text)) {
                    snapshot.status = "failed";
                    snapshot.reason = `HTTP ${resp.status} matched failPattern.`;
                    break;
                  }
                  if (resp.status === expectedHttpStatus && (!completeRe || completeRe.test(text))) {
                    snapshot.status = "matched";
                    snapshot.reason = `HTTP ${resp.status} reached expected readiness.`;
                    break;
                  }
                  if (resp.status >= 500) {
                    snapshot.status = "failed";
                    snapshot.reason = `Endpoint returned HTTP ${resp.status}.`;
                    break;
                  }
                } catch (err) {
                  snapshot.lastHttpStatus = null;
                  snapshot.lastOutputTail = err instanceof Error ? err.message : String(err);
                }
              } else if (kind === "bgJob") {
                const entry = getManagedTerminal(jobId);
                if (!entry) {
                  snapshot.status = "failed";
                  snapshot.reason = `Background job '${jobId}' no longer exists.`;
                  break;
                }
                snapshot.lastExitCode = entry.exitCode ?? null;
                snapshot.lastOutputTail = entry.buffer.slice(-4000);
                if (failRe && failRe.test(entry.buffer)) {
                  snapshot.status = "failed";
                  snapshot.reason = "Matched failPattern in background job logs.";
                  break;
                }
                if (entry.exited) {
                  if (entry.exitCode && entry.exitCode !== 0) {
                    snapshot.status = "failed";
                    snapshot.reason = `Background job exited with code ${entry.exitCode}.`;
                  } else {
                    snapshot.status = "matched";
                    snapshot.reason = "Background job completed cleanly (exit 0).";
                  }
                  break;
                }
                if (completeRe && completeRe.test(entry.buffer)) {
                  snapshot.status = "matched";
                  snapshot.reason = "Matched completePattern in background job logs.";
                  break;
                }
              }

              if (snapshot.checksDone >= maxChecks || Date.now() >= deadline) {
                snapshot.status = "timed_out";
                snapshot.reason = `Stopped after ${snapshot.checksDone} checks without terminal match.`;
                break;
              }
              const ok = await sleepAbortable(intervalSeconds * 1000, mergedAbort.signal);
              if (!ok) break;
            }

            if (mergedAbort.signal.aborted && snapshot.status === "watching") {
              snapshot.status = "cancelled";
              snapshot.reason = "Monitor stopped or session disposed.";
            }
          } finally {
            taskSignal.removeEventListener("abort", forwardAbort);
            localAbort.signal.removeEventListener("abort", forwardAbort);
            snapshot.finishedAt = Date.now();
          }

          if (snapshot.status !== "cancelled") {
            const summary =
              `Monitor '${label}' (${watchId}, kind=${kind}) finished with status=${snapshot.status} after ${snapshot.checksDone} check(s).` +
              (snapshot.reason ? ` Reason: ${snapshot.reason}` : "") +
              (snapshot.lastOutputTail ? `\nTrailing output:\n${snapshot.lastOutputTail.slice(-1500)}` : "");
            await bridge.notifyWatchUpdate(threadId, label, snapshot.status, summary).catch(() => undefined);
          }

          return {
            watchId,
            status: snapshot.status,
            checksDone: snapshot.checksDone,
            reason: snapshot.reason,
          };
        },
      });
      snapshot.taskId = launched.taskId;

      return {
        content: [
          {
            type: "text",
            text: `Started monitor ${watchId} (${label}, kind=${kind}, interval=${intervalSeconds}s, maxChecks=${maxChecks}). You will be woken reactively if it finishes, fails, or times out. Use watchStatus to inspect anytime.`,
          },
        ],
        details: { ok: true, watch: snapshot },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "watchStatus",
    label: "Check post-action monitors",
    description: "Inspect status and latest trailing logs for one or all active/recent monitors started with watchStart.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        watchId: { type: "string", description: "Optional specific watchId to inspect" },
      },
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const watchId = typeof params.watchId === "string" ? params.watchId.trim() : "";
      const sessionId = getSessionId(ctx);
      if (watchId) {
        const found = activeWatches.get(watchId);
        if (!found) throw new Error(`Monitor not found: ${watchId}`);
        return {
          content: [{ type: "text", text: JSON.stringify(found.snapshot, null, 2) }],
          details: { ok: true, watch: found.snapshot },
        };
      }
      const list = [...activeWatches.values()]
        .map((v) => v.snapshot)
        .filter((s) => s.sessionId === sessionId || sessionId === "default");
      return {
        content: [{ type: "text", text: list.length ? JSON.stringify(list, null, 2) : "No monitors recorded in this session." }],
        details: { ok: true, count: list.length, watches: list },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "watchStop",
    label: "Stop post-action monitor",
    description: "Stop an active post-action monitor started with watchStart.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        watchId: { type: "string", description: "Monitor watchId to stop (or omit with stopAll=true)" },
        stopAll: { type: "boolean", description: "Stop all active monitors for the current session" },
      },
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const watchId = typeof params.watchId === "string" ? params.watchId.trim() : "";
      const stopAll = params.stopAll === true;
      const sessionId = getSessionId(ctx);
      const bridge = resolveWatchBridge();
      let stopped = 0;

      for (const entry of activeWatches.values()) {
        const matches = stopAll
          ? entry.snapshot.sessionId === sessionId && entry.snapshot.status === "watching"
          : entry.snapshot.watchId === watchId;
        if (!matches) continue;
        entry.snapshot.status = "cancelled";
        entry.snapshot.finishedAt = Date.now();
        entry.controller.abort();
        if (entry.snapshot.taskId) {
          await bridge.cancelTask(entry.snapshot.taskId).catch(() => undefined);
        }
        stopped += 1;
      }

      if (!stopAll && watchId && stopped === 0) {
        throw new Error(`Monitor not found: ${watchId}`);
      }
      return {
        content: [{ type: "text", text: `Stopped ${stopped} monitor(s).` }],
        details: { ok: true, stopped },
      };
    },
  });
}
