/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { teamToolsHandlers } from "@app/teamTeam";
import { registerGuardedTool } from "../../tools/common/toolSafety";
import { listRunningTasks, listSessionJobs, listSubagentChildren } from "../common/runtime";

export function registerSubagentControlTools(ninsorAgent: ExtensionAPI): void {
  registerGuardedTool(ninsorAgent, {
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

  registerGuardedTool(ninsorAgent, {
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

  registerGuardedTool(ninsorAgent, {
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
}
