/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { teamToolsHandlers } from "@ninide/team-team";
import {
  listAutomations,
  mutateAutomations,
  refreshNextRun,
  type Automation,
} from "../../../automation/automationStore";
import { listRunningTasks, listSessionJobs, listSubagentChildren } from "../../hostModules/subagentRuntime";
import { resolveToolPath } from "../fs/paths";
import { registerGuardedTool } from "../toolSafety";
import { runToolchainCommand } from "../toolchain/exec";

export function registerOrchestrationTools(pi: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(pi, {
    name: "subRun",
    label: "Spawn background subagent task",
    description: "Create a coordinated multi-agent subagent team/task for isolated execution in the workspace.",
    access: "exec",
    parameters: {
      type: "object",
      properties: {
        goal: { type: "string", description: "Concrete task prompt / goal for the worker subagent" },
        size: { type: "string", enum: ["small", "medium", "large"], description: "Worker size tier (default small)" },
      },
      required: ["goal"],
    },
    execute: async (_id, params) => {
      const goal = String(params.goal ?? "").trim();
      if (!goal) throw new Error("'goal' is required.");
      const size = params.size === "medium" || params.size === "large" ? params.size : "small";
      const team = await teamToolsHandlers.create(goal, size);
      return {
        content: [{ type: "text", text: JSON.stringify({ ok: true, teamId: team.id, status: team.status, members: team.members.length }, null, 2) }],
        details: { ok: true, teamId: team.id, memberCount: team.members.length },
      };
    },
  });

  registerGuardedTool(pi, {
    name: "subWait",
    label: "Inspect subagent & job status",
    description: "Inspect status of running subagent teams, active background tasks, or session jobs.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        teamId: { type: "string", description: "Optional teamId returned by subRun/swarmRun" },
        sessionId: { type: "string", description: "Optional parent sessionId to inspect session jobs & child subagents" },
      },
    },
    execute: async (_id, params) => {
      if (typeof params.teamId === "string" && params.teamId.trim()) {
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

  registerGuardedTool(pi, {
    name: "swarmRun",
    label: "Dispatch parallel agent swarm",
    description: "Spawn a multi-agent parallel swarm across a decomposed engineering goal cleanly.",
    access: "exec",
    parameters: {
      type: "object",
      properties: {
        goal: { type: "string", description: "Parallel objective for worker swarm" },
        size: { type: "string", enum: ["medium", "large"], description: "Swarm worker pool size (default medium)" },
      },
      required: ["goal"],
    },
    execute: async (_id, params) => {
      const goal = String(params.goal ?? "").trim();
      if (!goal) throw new Error("'goal' is required.");
      const size = params.size === "large" ? "large" : "medium";
      const team = await teamToolsHandlers.create(goal, size);
      return {
        content: [{ type: "text", text: JSON.stringify({ ok: true, teamId: team.id, status: team.status, workers: team.members.map((m) => ({ id: m.id, role: m.role, status: m.status })) }, null, 2) }],
        details: { ok: true, teamId: team.id, workerCount: team.members.length },
      };
    },
  });

  registerGuardedTool(pi, {
    name: "cronAdd",
    label: "Schedule recurring automation",
    description: "Register a new scheduled automation task in NinIDE's persistent automation scheduler.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "Automation display name" },
        prompt: { type: "string", description: "Prompt to execute on schedule" },
        freq: { type: "string", enum: ["HOURLY", "DAILY", "WEEKLY", "MONTHLY"], description: "Schedule frequency (default DAILY)" },
        interval: { type: "number", description: "Interval count (default 1)" },
        hour: { type: "number", description: "Hour of day 0-23 (default 9)" },
        minute: { type: "number", description: "Minute 0-59 (default 0)" },
      },
      required: ["name", "prompt"],
    },
    execute: async (_id, params) => {
      const freq = (["HOURLY", "DAILY", "WEEKLY", "MONTHLY"].includes(String(params.freq))
        ? String(params.freq)
        : "DAILY") as "HOURLY" | "DAILY" | "WEEKLY" | "MONTHLY";
      const created = refreshNextRun({
        id: `auto-${Date.now().toString(36)}`,
        name: String(params.name).trim(),
        prompt: String(params.prompt).trim(),
        cwds: baseCwd,
        status: "ACTIVE",
        skills: [],
        connectorIds: [],
        permissionMode: "fullAccess",
        scheduleType: "recurring",
        schedule: {
          freq,
          interval: Math.max(1, Math.trunc(Number(params.interval ?? 1))),
          byday: [],
          bymonthday: [],
          bymonth: [],
          byhour: Number.isFinite(Number(params.hour)) ? Number(params.hour) : 9,
          byminute: Number.isFinite(Number(params.minute)) ? Number(params.minute) : 0,
          intervalHours: Math.max(1, Math.trunc(Number(params.interval ?? 1))),
        },
        pushToWeChat: false,
        createdAt: new Date().toISOString(),
      } satisfies Automation);

      await mutateAutomations((file) => {
        file.automations.push(created);
      });
      return {
        content: [{ type: "text", text: JSON.stringify({ ok: true, id: created.id, nextRunAt: created.nextRunAt }, null, 2) }],
        details: { ok: true, id: created.id, nextRunAt: created.nextRunAt },
      };
    },
  });

  registerGuardedTool(pi, {
    name: "cronManage",
    label: "Manage scheduled automations",
    description: "List, pause, resume, or remove NinIDE scheduled automations cleanly.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "pause", "resume", "remove"], description: "Automation action" },
        id: { type: "string", description: "Automation ID (required for pause/resume/remove)" },
      },
      required: ["action"],
    },
    execute: async (_id, params) => {
      const action = String(params.action);
      if (action === "list") {
        const items = await listAutomations();
        return {
          content: [{ type: "text", text: JSON.stringify(items.map((a) => ({ id: a.id, name: a.name, status: a.status, nextRunAt: a.nextRunAt })), null, 2) }],
          details: { ok: true, count: items.length },
        };
      }
      const targetId = String(params.id ?? "").trim();
      if (!targetId) throw new Error("'id' is required for pause/resume/remove");
      let found = false;
      await mutateAutomations((file) => {
        const idx = file.automations.findIndex((a) => a.id === targetId);
        if (idx < 0) return;
        found = true;
        if (action === "remove") {
          file.automations.splice(idx, 1);
        } else {
          const item = file.automations[idx]!;
          item.status = action === "pause" ? "PAUSED" : "ACTIVE";
          file.automations[idx] = refreshNextRun(item);
        }
      });
      if (!found) throw new Error(`Automation not found: ${targetId}`);
      return {
        content: [{ type: "text", text: `${action}d automation ${targetId}` }],
        details: { ok: true, action, id: targetId },
      };
    },
  });

  registerGuardedTool(pi, {
    name: "ctxCompact",
    label: "Compact active context",
    description: "Trigger session context compaction or report current token headroom cleanly.",
    access: "write",
    parameters: {
      type: "object",
      properties: {},
    },
    execute: async (_id, _params, _sig, _upd, ctx) => {
      const extCtx = ctx as {
        getContextUsage?: () => { tokens?: number; contextWindow?: number };
        compact?: () => void;
      } | undefined;
      const usage = extCtx?.getContextUsage?.();
      if (extCtx?.compact) {
        extCtx.compact();
        return {
          content: [{ type: "text", text: `Compaction requested (current usage=${JSON.stringify(usage ?? {})}).` }],
          details: { ok: true, compacted: true, usage },
        };
      }
      return {
        content: [{ type: "text", text: `Context usage snapshot: ${JSON.stringify(usage ?? { available: false })}` }],
        details: { ok: true, compacted: false, usage },
      };
    },
  });

  registerGuardedTool(pi, {
    name: "verifyGate",
    label: "Pre-completion verification gate",
    description: "Run automated verification checks (TypeScript typecheck, targeted test, and git status hygiene check) before reporting completion.",
    access: "exec",
    timeoutMs: 180_000,
    parameters: {
      type: "object",
      properties: {
        cwd: { type: "string", description: "Target directory (defaults to workspace root)" },
        testTarget: { type: "string", description: "Optional targeted test path for Vitest" },
      },
    },
    execute: async (_id, params, signal) => {
      const cwd = resolveToolPath(baseCwd, params.cwd);
      const report: Array<{ check: string; ok: boolean; summary: string }> = [];

      const tscBin = join(cwd, "node_modules", "typescript", "bin", "tsc");
      if (existsSync(tscBin)) {
        const res = await runToolchainCommand("node", [tscBin, "--noEmit"], cwd, 120_000, signal);
        report.push({
          check: "tsc --noEmit",
          ok: res.exitCode === 0,
          summary: res.exitCode === 0 ? "0 errors" : [res.stdout, res.stderr].filter(Boolean).join("\n").slice(0, 1500),
        });
      }

      const testTarget = typeof params.testTarget === "string" && params.testTarget.trim() ? params.testTarget.trim() : undefined;
      const vitestBin = join(cwd, "node_modules", "vitest", "vitest.mjs");
      if (testTarget && existsSync(vitestBin)) {
        const res = await runToolchainCommand("node", [vitestBin, "run", testTarget], cwd, 120_000, signal);
        report.push({
          check: `vitest ${testTarget}`,
          ok: res.exitCode === 0,
          summary: [res.stdout, res.stderr].filter(Boolean).join("\n").slice(-1500),
        });
      }

      if (existsSync(join(cwd, ".git"))) {
        const res = await runToolchainCommand("git", ["status", "--short"], cwd, 15_000, signal);
        report.push({
          check: "git status",
          ok: res.exitCode === 0,
          summary: res.stdout || "Clean working tree",
        });
      }

      const allPassed = report.every((r) => r.ok);
      return {
        content: [{ type: "text", text: JSON.stringify({ allPassed, checks: report }, null, 2) }],
        details: { ok: allPassed, allPassed, checkCount: report.length },
      };
    },
  });
}
