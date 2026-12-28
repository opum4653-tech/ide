/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { executeBatchTaskDag, type BatchTaskSpec } from "../../tools/workflow/tasks/batchTaskTool";
import { resolveActiveCwd } from "../../tools/fs/workspace/paths";
import { registerGuardedTool } from "../../tools/common/toolSafety";
import { buildSubagentGoal, listSubagentPresets, type SubagentPreset } from "../common/agentCatalog";

const MAX_AGENTS_PER_CALL = 12;
const MAX_OUTPUT_CHARS = 4_000;

function sessionIdFromCtx(ctx: unknown): string {
  const rec = ctx as { sessionManager?: { getSessionId?: () => string }; sessionId?: string } | undefined;
  return rec?.sessionManager?.getSessionId?.() ?? rec?.sessionId ?? "default";
}

interface RequestedAgent {
  agent: string;
  task: string;
}

function splitModel(raw?: string): { provider?: string; model?: string } {
  const value = raw?.trim();
  if (!value) return {};
  const slash = value.indexOf("/");
  if (slash > 0) return { provider: value.slice(0, slash), model: value.slice(slash + 1) };
  return { model: value };
}

function parseRequestedAgents(raw: unknown, presets: readonly SubagentPreset[]): Array<{ preset: SubagentPreset; task: string }> {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error("`agents` must be a non-empty array of { agent, task } objects.");
  }
  if (raw.length > MAX_AGENTS_PER_CALL) {
    throw new Error(`Too many agents in one call (${raw.length}); the limit is ${MAX_AGENTS_PER_CALL}.`);
  }
  const available = presets.map((p) => p.id).join(", ");
  return raw.map((item, index) => {
    const rec = (item ?? {}) as Partial<RequestedAgent>;
    const id = typeof rec.agent === "string" ? rec.agent.trim().toLowerCase() : "";
    const task = typeof rec.task === "string" ? rec.task.trim() : "";
    if (!id) throw new Error(`agents[${index}].agent is required. Known agents: ${available}`);
    if (!task) throw new Error(`agents[${index}].task is required.`);
    const found = presets.find((p) => p.id === id);
    if (!found) throw new Error(`Unknown agent '${id}'. Known agents: ${available}`);
    return { preset: found, task };
  });
}

export function registerAgentTeamTools(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "agentCatalog",
    label: "List specialized subagents",
    description:
      "List the specialized subagents the main agent can run in parallel with `multiAgent` " +
      "(built-in roles plus user agents from the agents folders).",
    access: "readonly",
    executionMode: "parallel",
    parameters: { type: "object", properties: {} },
    execute: async (_id, _params, _signal, _onUpdate, ctx) => {
      const cwd = resolveActiveCwd(baseCwd, ctx);
      const presets = await listSubagentPresets(cwd);
      const list = presets.map((p) => ({
        agent: p.id,
        title: p.title,
        description: p.description,
        readOnly: p.readOnly,
        source: p.source,
        tools: p.tools,
      }));
      return {
        content: [{ type: "text", text: JSON.stringify({ count: list.length, agents: list }, null, 2) }],
        details: { ok: true, count: list.length, agents: list },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "multiAgent",
    label: "Run many specialized subagents in parallel",
    description:
      "Run up to 12 named subagents at the same time, each on its own task, and return every result. " +
      "Use `agentCatalog` to see the names. Read-only agents never edit files.",
    access: "exec",
    parameters: {
      type: "object",
      properties: {
        agents: {
          type: "array",
          description: "Agents to run in parallel.",
          items: {
            type: "object",
            properties: {
              agent: { type: "string", description: "Agent id from agentCatalog, e.g. explorer, reviewer, tester" },
              task: { type: "string", description: "Concrete task for this agent" },
            },
            required: ["agent", "task"],
          },
        },
        failurePolicy: {
          type: "string",
          enum: ["continue", "fail_fast"],
          description: "What to do when one agent fails (default continue).",
        },
      },
      required: ["agents"],
    },
    execute: async (_id, params, signal, _onUpdate, ctx) => {
      const cwd = resolveActiveCwd(baseCwd, ctx);
      const presets = await listSubagentPresets(cwd);
      const requested = parseRequestedAgents(params.agents, presets);
      const failurePolicy = params.failurePolicy === "fail_fast" ? "fail_fast" : "continue";
      const tasks: BatchTaskSpec[] = requested.map((entry, index) => ({
        id: `a${index + 1}-${entry.preset.id}`,
        role: entry.preset.role,
        goal: buildSubagentGoal(entry.preset, entry.task),
        tools: entry.preset.tools,
        readOnly: entry.preset.readOnly,
        ...splitModel(entry.preset.model),
      }));

      const outcome = await executeBatchTaskDag({
        tasks,
        baseCwd: cwd,
        sessionId: sessionIdFromCtx(ctx),
        failurePolicy,
        signal,
      });

      const trimmed: Record<string, { status: string; agent: string; output: string }> = {};
      for (const [taskId, result] of Object.entries(outcome.results)) {
        const agent = requested[Number(/^a(\d+)/.exec(taskId)?.[1] ?? "1") - 1]?.preset.id ?? "unknown";
        trimmed[taskId] = {
          agent,
          status: result.status,
          output:
            result.output.length > MAX_OUTPUT_CHARS
              ? `${result.output.slice(0, MAX_OUTPUT_CHARS)}\n... [truncated ${result.output.length - MAX_OUTPUT_CHARS} characters]`
              : result.output,
        };
      }
      const text = JSON.stringify(
        { ok: outcome.ok, counts: outcome.counts, results: trimmed },
        null,
        2,
      );
      return {
        content: [{ type: "text", text }],
        details: { ok: outcome.ok, counts: outcome.counts, results: trimmed, cwd: resolve(cwd) },
      };
    },
  });
}
