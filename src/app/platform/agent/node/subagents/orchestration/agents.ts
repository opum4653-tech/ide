/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { resolve } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { executeBatchTaskDag, type BatchTaskSpec } from "../../tools/workflow/tasks/batchTaskTool";
import { resolveActiveCwd } from "../../tools/fs/workspace/paths";
import { buildSubagentGoal, listSubagentPresets, type SubagentPreset } from "../common/agentCatalog";
import { registerGuardedTool } from "../../tools/common/toolSafety";
import { listRunningTasks, listSessionJobs, listSubagentChildren } from "../common/runtime";

function sessionIdFromCtx(ctx: unknown): string {
  const rec = ctx as { sessionManager?: { getSessionId?: () => string }; sessionId?: string } | undefined;
  const id = rec?.sessionManager?.getSessionId?.() ?? rec?.sessionId;
  return typeof id === "string" && id.trim() ? id.trim() : "default";
}

function splitModel(raw?: string): { provider?: string; model?: string } {
  const value = raw?.trim();
  if (!value) return {};
  const slash = value.indexOf("/");
  if (slash > 0) return { provider: value.slice(0, slash), model: value.slice(slash + 1) };
  return { model: value };
}

async function requirePreset(cwd: string, presetId: string): Promise<SubagentPreset> {
  const presets = await listSubagentPresets(cwd);
  const key = presetId.trim().toLowerCase();
  const found = presets.find((preset) => preset.id.toLowerCase() === key);
  if (!found) {
    throw new Error(`Unknown agent '${presetId}'. Known agents: ${presets.map((p) => p.id).join(", ")}`);
  }
  return found;
}

function presetTask(id: string, preset: SubagentPreset, goal: string): BatchTaskSpec {
  return {
    id,
    role: preset.role,
    goal: buildSubagentGoal(preset, goal),
    tools: preset.tools,
    readOnly: preset.readOnly,
    ...splitModel(preset.model),
  };
}

const MAX_TASK_OUTPUT_CHARS = 4_000;

function trimOutput(output: string): string {
  return output.length > MAX_TASK_OUTPUT_CHARS
    ? `${output.slice(0, MAX_TASK_OUTPUT_CHARS)}\n... [truncated ${output.length - MAX_TASK_OUTPUT_CHARS} characters]`
    : output;
}

export function registerSubagentControlTools(ninsorAgent: ExtensionAPI, baseCwd?: string): void {
  const rootCwd = resolve(baseCwd ?? process.cwd());

  registerGuardedTool(ninsorAgent, {
    name: "subRun",
    label: "Spawn background subagent task",
    description:
      "Run one specialized subagent task on the canonical team runner with the shared delegation ledger, abort signal, and billing policy.",
    access: "exec",
    timeoutMs: 300_000,
    parameters: {
      type: "object",
      properties: {
        goal: { type: "string", description: "Concrete task prompt / goal for the worker subagent" },
        agent: { type: "string", description: "Subagent preset id from agentCatalog (default implementer)" },
        size: { type: "string", enum: ["small", "medium", "large"], description: "Worker size tier (default small)" },
        model: { type: "string", description: "Optional model override (provider/model or model id)" },
      },
      required: ["goal"],
    },
    execute: async (_id, params, signal, _onUpdate, ctx) => {
      const goal = String(params.goal ?? "").trim();
      if (!goal) throw new Error("'goal' is required.");
      const cwd = resolveActiveCwd(rootCwd, ctx);
      const preset = await requirePreset(cwd, typeof params.agent === "string" && params.agent.trim() ? params.agent : "implementer");
      const modelOverride = typeof params.model === "string" ? splitModel(params.model) : {};
      const task = { ...presetTask("sub-1", preset, goal), ...modelOverride };
      const outcome = await executeBatchTaskDag({
        tasks: [task],
        baseCwd: cwd,
        sessionId: sessionIdFromCtx(ctx),
        failurePolicy: "continue",
        signal,
        depth: 1,
      });
      const result = outcome.results["sub-1"] ?? { status: "failed", output: "Subagent produced no result." };
      const payload = {
        ok: outcome.ok,
        taskId: "sub-1",
        agent: preset.id,
        status: result.status,
        output: trimOutput(result.output),
      };
      return {
        content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
        isError: !outcome.ok,
        details: payload,
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "subWait",
    label: "Inspect subagent & job status",
    description: "Inspect status of running subagent teams, active background tasks, or session jobs.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        teamId: { type: "string", description: "Optional Agent Team id for teamSpawn/teamList" },
        sessionId: { type: "string", description: "Optional parent sessionId to inspect session jobs & child subagents" },
      },
    },
    execute: async (_id, params) => {
      if (typeof params.teamId === "string" && params.teamId.trim()) {
        const { teamToolsHandlers } = await import("@app/teamTeam");
        const team = await teamToolsHandlers.status(params.teamId.trim());
        if (!team) throw new Error(`Team not found: ${String(params.teamId)}`);
        return {
          content: [{ type: "text", text: JSON.stringify(team, null, 2) }],
          details: { ok: true, teamId: team.id, status: team.status },
        };
      }
      const sid = typeof params.sessionId === "string" ? params.sessionId.trim() : "";
      const snapshot = {
        runningTasks: listRunningTasks(),
        sessionJobs: sid ? listSessionJobs(sid) : [],
        subagents: sid ? await listSubagentChildren(sid) : [],
      };
      return {
        content: [{ type: "text", text: JSON.stringify(snapshot, null, 2) }],
        details: { ok: true, taskCount: snapshot.runningTasks.length, jobCount: snapshot.sessionJobs.length },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "swarmRun",
    label: "Dispatch parallel agent swarm",
    description:
      "Run a parallel specialist swarm on the canonical team runner (delegation ledger, abort signal, and billing policy apply to every worker).",
    access: "exec",
    timeoutMs: 300_000,
    parameters: {
      type: "object",
      properties: {
        goal: { type: "string", description: "Parallel objective for worker swarm" },
        size: { type: "string", enum: ["medium", "large"], description: "Swarm worker pool size (default medium)" },
        model: { type: "string", description: "Optional model override for all workers (provider/model or model id)" },
      },
      required: ["goal"],
    },
    execute: async (_id, params, signal, _onUpdate, ctx) => {
      const goal = String(params.goal ?? "").trim();
      if (!goal) throw new Error("'goal' is required.");
      const cwd = resolveActiveCwd(rootCwd, ctx);
      const size = params.size === "large" ? "large" : "medium";
      const roleIds = size === "large"
        ? ["explorer", "implementer", "tester", "reviewer"]
        : ["explorer", "implementer"];
      const modelOverride = typeof params.model === "string" ? splitModel(params.model) : {};
      const tasks: BatchTaskSpec[] = [];
      for (let index = 0; index < roleIds.length; index += 1) {
        const roleId = roleIds[index]!;
        try {
          const preset = await requirePreset(cwd, roleId);
          tasks.push({
            ...presetTask(`sw${index + 1}-${preset.id}`, preset, goal),
            ...modelOverride,
          });
        } catch {
          // A user override may have removed a default role; skip it.
        }
      }
      if (tasks.length === 0) {
        throw new Error("No swarm worker presets are available.");
      }
      const outcome = await executeBatchTaskDag({
        tasks,
        baseCwd: cwd,
        sessionId: sessionIdFromCtx(ctx),
        failurePolicy: "continue",
        signal,
        depth: 1,
      });
      const workers = tasks.map((task) => {
        const result = outcome.results[task.id] ?? { status: "failed", output: "No result." };
        return {
          id: task.id,
          role: task.role,
          status: result.status,
          output: trimOutput(result.output),
        };
      });
      const payload = { ok: outcome.ok, size, counts: outcome.counts, workers };
      return {
        content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
        isError: !outcome.ok,
        details: payload,
      };
    },
  });
}
