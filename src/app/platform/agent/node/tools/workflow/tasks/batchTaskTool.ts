/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from ByteDance DeerFlow (`deerflow/tools/builtins/batch_task_tool.py` & `subagents/batch_runtime.py`):
 *  Copyright (c) 2025 ByteDance Ltd. and/or its affiliates — MIT License.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { TeamRunner } from "@app/teamTeam";
import { getAgentHostDeps } from "../../../../common/contracts/hostDeps";
import { getBrainController } from "../../../brain";
import { getSubagentHostRuntime } from "../../../subagents/common/runtime";
import { createTeamRunner, isTeamRunnerInstalled } from "../../../subagents/orchestration/team";
import { resolveActiveCwd } from "../../fs/workspace/paths";
import { registerGuardedTool } from "../../common/toolSafety";

export interface BatchTaskSpec {
  id: string;
  role: string;
  goal: string;
  dependsOn?: string[];
  /** Tool allowlist (VS Code aliases or concrete tool names) for the child session. */
  tools?: string[];
  /** When true, file-mutating tools are removed from the child session. */
  readOnly?: boolean;
  provider?: string;
  model?: string;
}

export type BatchFailurePolicy = "fail_fast" | "continue";

export type BatchTaskStatus = "completed" | "failed" | "cancelled" | "not_started";

export interface BatchTaskResult {
  status: BatchTaskStatus;
  output: string;
}

export interface ExecuteBatchOptions {
  tasks: readonly BatchTaskSpec[];
  baseCwd: string;
  sessionId: string;
  tenantId?: string;
  failurePolicy?: BatchFailurePolicy;
  signal?: AbortSignal;
  /** Delegation depth passed to the shared DelegationLedger (default 1 = direct child). */
  depth?: number;
  runnerFactory?: () => TeamRunner | null;
}

export function buildBatchExecutionWaves(tasks: readonly BatchTaskSpec[]): BatchTaskSpec[][] {
  const byId = new Map<string, BatchTaskSpec>();
  for (const t of tasks) {
    if (!t.id || byId.has(t.id)) {
      throw new Error(`Duplicate or empty batch task id: '${t.id}'`);
    }
    byId.set(t.id, t);
  }
  for (const t of tasks) {
    for (const dep of t.dependsOn ?? []) {
      if (!byId.has(dep)) {
        throw new Error(`Batch task '${t.id}' depends on unknown task '${dep}'`);
      }
      if (dep === t.id) {
        throw new Error(`Batch task '${t.id}' cannot depend on itself`);
      }
    }
  }

  const remaining = new Set(byId.keys());
  const completed = new Set<string>();
  const waves: BatchTaskSpec[][] = [];

  while (remaining.size > 0) {
    const wave: BatchTaskSpec[] = [];
    for (const id of remaining) {
      const t = byId.get(id)!;
      const deps = t.dependsOn ?? [];
      if (deps.every((d) => completed.has(d))) {
        wave.push(t);
      }
    }
    if (wave.length === 0) {
      throw new Error("Cycle detected in batchTask dependency graph");
    }
    for (const t of wave) {
      remaining.delete(t.id);
      completed.add(t.id);
    }
    waves.push(wave);
  }
  return waves;
}

export async function executeBatchTaskDag(opts: ExecuteBatchOptions): Promise<{
  ok: boolean;
  failurePolicy: BatchFailurePolicy;
  waves: string[][];
  results: Record<string, BatchTaskResult>;
  counts: Record<BatchTaskStatus, number>;
}> {
  const failurePolicy: BatchFailurePolicy = opts.failurePolicy === "continue" ? "continue" : "fail_fast";
  const waves = buildBatchExecutionWaves(opts.tasks);
  const controller = getBrainController();
  const results: Record<string, BatchTaskResult> = {};
  const tenantId =
    opts.tenantId ??
    getAgentHostDeps().billing?.getActiveTenantId?.() ??
    "default";

  const batchAbort = new AbortController();
  const onParentAbort = () => {
    batchAbort.abort(opts.signal?.reason ?? new Error("Batch aborted by caller"));
  };
  if (opts.signal?.aborted) {
    onParentAbort();
  } else {
    opts.signal?.addEventListener("abort", onParentAbort, { once: true });
  }

  let haltSubsequentWaves = false;

  try {
    for (const wave of waves) {
      if (haltSubsequentWaves || batchAbort.signal.aborted) {
        for (const task of wave) {
          results[task.id] = {
            status: batchAbort.signal.aborted && opts.signal?.aborted ? "cancelled" : "not_started",
            output: opts.signal?.aborted ? "Aborted before wave start" : "Not started due to prior failure",
          };
        }
        continue;
      }

      const settled = await Promise.allSettled(
        wave.map(async (task) => {
          if (batchAbort.signal.aborted) {
            results[task.id] = { status: "cancelled", output: "Cancelled before start" };
            return;
          }
          const failedDep = (task.dependsOn ?? []).find((d) => results[d]?.status !== "completed");
          if (failedDep) {
            results[task.id] = {
              status: "not_started",
              output: `Skipped because dependency '${failedDep}' did not complete (${results[failedDep]?.status ?? "unknown"})`,
            };
            return;
          }

          const taskAbort = new AbortController();
          const onBatchAbort = () => {
            taskAbort.abort(batchAbort.signal.reason ?? new Error("Sibling failed or batch aborted"));
          };
          batchAbort.signal.addEventListener("abort", onBatchAbort, { once: true });

          const depthCheck = controller?.delegationLedger.canDelegateAtDepth(opts.depth ?? 1);
          if (depthCheck && !depthCheck.allowed) {
            results[task.id] = { status: "failed", output: depthCheck.reason };
            if (failurePolicy === "fail_fast") {
              haltSubsequentWaves = true;
              batchAbort.abort(new Error(depthCheck.reason));
            }
            return;
          }

          const ledgerId = `batch:${opts.sessionId}:${task.id}:${Date.now().toString(36)}`;
          let ledgerClosed = false;
          const closeLedger = (status: "completed" | "failed" | "cancelled", tokens?: number, error?: string) => {
            if (ledgerClosed) return;
            ledgerClosed = true;
            controller?.delegationLedger.finish(ledgerId, { status, tokensUsed: tokens, error });
          };

          controller?.delegationLedger.start({
            id: ledgerId,
            sessionId: opts.sessionId,
            role: task.role,
            goal: task.goal,
          });

          try {
            const depContext = (task.dependsOn ?? [])
              .map((d) => `[${d}]: ${results[d]?.output ?? ""}`)
              .filter(Boolean)
              .join("\n");
            const prompt = depContext ? `${task.goal}\n\nDependency outputs:\n${depContext}` : task.goal;

            if (controller?.subagents) {
              await controller.subagents.prepareContext({
                parentThreadId: opts.sessionId,
                childThreadId: `${opts.sessionId}:batch:${task.id}`,
                forked: false,
                taskPrompt: prompt,
              });
            }

            const runner = opts.runnerFactory ? opts.runnerFactory() : (() => {
              if (!isTeamRunnerInstalled()) return null;
              const host = getSubagentHostRuntime();
              return host.state.modelRuntime
                ? createTeamRunner(host.state.modelRuntime, opts.baseCwd, () => host.state.model as never)
                : null;
            })();

            if (!runner) {
              closeLedger("failed", undefined, "team_runner_unavailable");
              results[task.id] = { status: "failed", output: "Canonical team runner unavailable" };
              if (failurePolicy === "fail_fast") {
                haltSubsequentWaves = true;
                batchAbort.abort(new Error(`Task '${task.id}' failed: runner unavailable`));
              }
              return;
            }

            const outcome = await runner.runMember(
              {
                tenantId,
                teamId: `batch-${opts.sessionId}`,
                memberId: task.id,
                role: task.role,
                goal: prompt,
                ...(task.tools ? { tools: task.tools } : {}),
                ...(task.readOnly !== undefined ? { readOnly: task.readOnly } : {}),
                ...(task.provider ? { provider: task.provider } : {}),
                ...(task.model ? { model: task.model } : {}),
              },
              taskAbort.signal,
            );

            if (taskAbort.signal.aborted) {
              closeLedger("cancelled", undefined, "aborted_during_execution");
              results[task.id] = { status: "cancelled", output: "Cancelled while running" };
              return;
            }

            const text = typeof outcome === "string" ? outcome : outcome.text;
            const tokens = typeof outcome === "string" ? undefined : outcome.usage?.totalTokens;
            closeLedger("completed", tokens);
            results[task.id] = { status: "completed", output: text };
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            if (taskAbort.signal.aborted) {
              closeLedger("cancelled", undefined, msg);
              results[task.id] = { status: "cancelled", output: msg || "Cancelled" };
            } else {
              closeLedger("failed", undefined, msg);
              results[task.id] = { status: "failed", output: msg };
              if (failurePolicy === "fail_fast") {
                haltSubsequentWaves = true;
                batchAbort.abort(new Error(`Task '${task.id}' failed: ${msg}`));
              }
            }
          } finally {
            batchAbort.signal.removeEventListener("abort", onBatchAbort);
            if (!ledgerClosed) {
              closeLedger(taskAbort.signal.aborted ? "cancelled" : "failed", undefined, "unhandled_termination");
            }
          }
        }),
      );

      // Ensure no unexpected rejection escapes and mark halt if any promise rejected unexpectedly
      for (const s of settled) {
        if (s.status === "rejected" && failurePolicy === "fail_fast") {
          haltSubsequentWaves = true;
          batchAbort.abort(s.reason);
        }
      }
    }
  } finally {
    opts.signal?.removeEventListener("abort", onParentAbort);
  }

  const counts: Record<BatchTaskStatus, number> = {
    completed: 0,
    failed: 0,
    cancelled: 0,
    not_started: 0,
  };
  for (const t of opts.tasks) {
    const r = results[t.id] ?? { status: "not_started" as const, output: "Not started" };
    results[t.id] = r;
    counts[r.status] += 1;
  }

  return {
    ok: counts.failed === 0 && counts.cancelled === 0 && counts.not_started === 0,
    failurePolicy,
    waves: waves.map((w) => w.map((t) => t.id)),
    results,
    counts,
  };
}

export function registerBatchTaskTool(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "batchTask",
    label: "Batch Subagent DAG",
    description:
      "Execute a dependency-ordered DAG of subagent tasks in parallel waves with fail-fast sibling cancellation and delegation ledger tracking.",
    access: "exec",
    parameters: {
      type: "object",
      properties: {
        tasks: {
          type: "array",
          description: "Array of tasks with id, role, goal, and optional dependsOn task IDs",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              role: { type: "string" },
              goal: { type: "string" },
              dependsOn: { type: "array", items: { type: "string" } },
            },
            required: ["id", "role", "goal"],
          },
        },
        failurePolicy: {
          type: "string",
          enum: ["fail_fast", "continue"],
          description: "Failure handling policy: fail_fast (default, cancels running siblings) or continue independent tasks",
        },
      },
      required: ["tasks"],
    },
    execute: async (_id, params, signal, _onUpdate, ctx) => {
      const rawTasks = Array.isArray(params.tasks) ? (params.tasks as BatchTaskSpec[]) : [];
      if (rawTasks.length === 0) {
        return {
          content: [{ type: "text", text: JSON.stringify({ error: "tasks array must not be empty" }) }],
          isError: true,
          details: { ok: false },
        };
      }
      const failurePolicy: BatchFailurePolicy = params.failurePolicy === "continue" ? "continue" : "fail_fast";
      const ctxRec = ctx as { sessionManager?: { getSessionId?: () => string }; sessionId?: string } | undefined;
      const resolvedSession = ctxRec?.sessionManager?.getSessionId?.() ?? ctxRec?.sessionId;
      const sessionId = typeof resolvedSession === "string" && resolvedSession.trim() ? resolvedSession.trim() : "default";
      const tenantId = (ctx as { tenantId?: string } | undefined)?.tenantId;

      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const summary = await executeBatchTaskDag({
        tasks: rawTasks,
        baseCwd: activeCwd,
        sessionId,
        tenantId,
        failurePolicy,
        signal,
      });

      return {
        content: [{ type: "text", text: JSON.stringify(summary) }],
        isError: !summary.ok,
        details: {
          ok: summary.ok,
          taskCount: rawTasks.length,
          waveCount: summary.waves.length,
          counts: summary.counts,
        },
      };
    },
  });
}
