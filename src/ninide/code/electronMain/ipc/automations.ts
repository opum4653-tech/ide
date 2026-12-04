/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain } from "electron";

import { wrapIpcHandler } from "./wrap";
import { recordValue, requiredString } from "./validation";
import {
  computeNextRunAt,
  listAutomations,
  listRunRecords,
  markRun,
  mutateAutomations,
  refreshNextRun,
  startAutomationScheduler,
  type Automation,
} from "../automation/automationStore";
import { addMemory } from "../memory/memoryStore";
import { defaultAgentWorkspaceDir } from "../host/agent/mainAgent/core/hostPaths";
import type { AutomationRunRecord } from "@ninide/shared-types";

interface AutomationIpcDeps {
  ensureAgentHost: () => Promise<void>;
  agentHost: {
    getCwd: () => string | null | undefined;
    newSession: (cwd: string, modelId?: string, opts?: { traceId?: string }) => Promise<{ sessionId: string }>;
    getSession: () => { sessionId: string } | null;
     
    prompt: (text: string, options?: { sessionId?: string }) => Promise<void>;
  };
}

const DEFAULT_SCHEDULE = {
  freq: "DAILY",
  interval: 1,
  byday: [],
  bymonthday: [],
  bymonth: [],
  byhour: 9,
  byminute: 0,
  intervalHours: 1,
} as const;

function normalizeAutomation(input: Record<string, unknown>, fallbackCwd: string): Automation {
  const scheduleInput = (input.schedule ?? {}) as Record<string, unknown>;
  const freq = String(scheduleInput.freq ?? "DAILY");
  const rawCwds = typeof input.cwds === "string" ? input.cwds : "";
  const cwds = rawCwds
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .join(",");
  const schedule = {
    freq: (["DAILY", "WEEKLY", "MONTHLY", "YEARLY", "HOURLY"] as const).includes(freq as never)
      ? (freq as (typeof DEFAULT_SCHEDULE)["freq"])
      : "DAILY",
    interval: Math.max(1, Math.trunc(Number(scheduleInput.interval) || 1)),
    byday: Array.isArray(scheduleInput.byday) ? scheduleInput.byday.map(String) : [],
    bymonthday: Array.isArray(scheduleInput.bymonthday) ? scheduleInput.bymonthday.map((n) => Number(n)) : [],
    bymonth: Array.isArray(scheduleInput.bymonth) ? scheduleInput.bymonth.map((n) => Number(n)) : [],
    byhour: Number.isFinite(Number(scheduleInput.byhour)) ? Number(scheduleInput.byhour) : DEFAULT_SCHEDULE.byhour,
    byminute: Number.isFinite(Number(scheduleInput.byminute)) ? Number(scheduleInput.byminute) : DEFAULT_SCHEDULE.byminute,
    intervalHours: Math.max(1, Math.trunc(Number(scheduleInput.intervalHours) || 1)),
  };
  const createdAt = typeof input.createdAt === "string" && input.createdAt ? input.createdAt : new Date().toISOString();
  const automation: Automation = {
    id: typeof input.id === "string" && input.id ? input.id : `auto-${randomId()}`,
    name: typeof input.name === "string" ? input.name : "",
    prompt: typeof input.prompt === "string" ? input.prompt : "",
    cwds: cwds || fallbackCwd,
    status: input.status === "PAUSED" ? "PAUSED" : "ACTIVE",
    skills: Array.isArray(input.skills) ? input.skills.map(String) : [],
    connectorIds: Array.isArray(input.connectorIds) ? input.connectorIds.map(String) : [],
    permissionMode: input.permissionMode === "default" ? "default" : "fullAccess",
    scheduleType: input.scheduleType === "once" ? "once" : "recurring",
    schedule,
    pushToWeChat: input.pushToWeChat === true,
    createdAt,
  };
   
  for (const key of ["modelId", "expertId", "expertName", "scheduledDate", "scheduledTime", "validFromDate", "validUntilDate"] as const) {
    const value = input[key];
    if (typeof value === "string" && value) (automation as unknown as Record<string, unknown>)[key] = value;
  }
  if (input.modelIsThinking === true) automation.modelIsThinking = true;
  return refreshNextRun(automation);
}

function randomId(): string {
  return Math.random().toString(36).slice(2, 10);
}

function currentCwd(agentHost: AutomationIpcDeps["agentHost"]): string {
  const cwd = agentHost.getCwd()?.trim();
  return cwd || defaultAgentWorkspaceDir();
}

export function registerAutomationIpc(deps: AutomationIpcDeps): void {
  const { ensureAgentHost, agentHost } = deps;

  wrapIpcHandler("automations_snapshot", async () => ({
    automations: await listAutomations(),
    records: await listRunRecords(),
  }));

  wrapIpcHandler("automations_save", async (_e, args: unknown) => {
    const input = recordValue(args, "automations_save payload");
    const source = recordValue(input.automation, "automation");
    requiredString(source.name, "automation.name");
    requiredString(source.prompt, "automation.prompt");
    const automation = normalizeAutomation(source, currentCwd(agentHost));
    const saved = await mutateAutomations((file) => {
      const index = file.automations.findIndex((item) => item.id === automation.id);
      if (index >= 0) {
         
        const previous = file.automations[index];
        file.automations[index] = {
          ...automation,
          createdAt: previous.createdAt,
          ...(previous.lastRunAt ? { lastRunAt: previous.lastRunAt } : {}),
        };
        return file.automations[index];
      }
      file.automations.push(automation);
      return automation;
    });
    return saved;
  });

  wrapIpcHandler("automations_delete", async (_e, args: unknown) => {
    const input = recordValue(args, "automations_delete payload");
    const id = requiredString(input.id, "id");
    const deleted = await mutateAutomations((file) => {
      const before = file.automations.length;
      file.automations = file.automations.filter((item) => item.id !== id);
      return file.automations.length !== before;
    });
    return { deleted };
  });

  wrapIpcHandler("automations_set_status", async (_e, args: unknown) => {
    const input = recordValue(args, "automations_set_status payload");
    const id = requiredString(input.id, "id");
    const status = input.status === "PAUSED" ? "PAUSED" : "ACTIVE";
    const updated = await mutateAutomations((file) => {
      const target = file.automations.find((item) => item.id === id);
      if (!target) throw new Error(`automation not found: ${id}`);
      const next = refreshNextRun({ ...target, status });
      Object.assign(target, next);
      return target;
    });
    return { ok: true, automation: updated };
  });

  wrapIpcHandler("automations_run", async (_e, args: unknown) => {
    const input = recordValue(args, "automations_run payload");
    const id = requiredString(input.id, "id");
    const automation = (await listAutomations()).find((item) => item.id === id);
    if (!automation) throw new Error(`automation not found: ${id}`);
    const runId = await executeAutomation(automation);
    return { ok: true, runId };
  });

  wrapIpcHandler("automation_records_archive", async (_e, args: unknown) => {
    const input = recordValue(args, "automation_records_archive payload");
    const id = requiredString(input.id, "id");
    await mutateAutomations((file) => {
      const record = file.records.find((item) => item.id === id);
      if (!record) throw new Error(`automation run record not found: ${id}`);
      record.archived = input.archived !== false;
    });
    return { ok: true };
  });

  wrapIpcHandler("automation_records_delete", async (_e, args: unknown) => {
    const input = recordValue(args, "automation_records_delete payload");
    const id = requiredString(input.id, "id");
    const deleted = await mutateAutomations((file) => {
      const before = file.records.length;
      file.records = file.records.filter((item) => item.id !== id);
      return file.records.length !== before;
    });
    return { deleted };
  });

  async function executeAutomation(automation: Automation, existingRunId?: string): Promise<string> {
    await ensureAgentHost();
    const cwd = automation.cwds.split(",").map((item) => item.trim()).find(Boolean) || currentCwd(agentHost);
    const runId = existingRunId ?? `run-${randomId()}`;
     
    const created = await agentHost.newSession(cwd, automation.modelId);
    const sessionId = created.sessionId;
    await mutateAutomations((file) => {
      if (existingRunId) {
        const existingRecord = file.records.find((item) => item.id === existingRunId);
        if (existingRecord) existingRecord.sessionId = sessionId;
        const target = file.automations.find((item) => item.id === automation.id);
        if (target) target.lastRunAt = existingRecord?.startedAt ?? new Date().toISOString();
        return;
      }
      const record: AutomationRunRecord = {
        id: runId,
        automationId: automation.id,
        automationName: automation.name,
        status: "running",
        startedAt: new Date().toISOString(),
        sessionId,
        archived: false,
      };
      file.records.unshift(record);
      const target = file.automations.find((item) => item.id === automation.id);
      if (target) target.lastRunAt = record.startedAt;
    });

    let summary = "";
    try {
      await agentHost.prompt(
        `${automation.prompt}\n\n(This task was triggered by scheduled automation "${automation.name}". Summarize what you did in two or three sentences when done.)`,
        { sessionId },
      );
      summary = `Session ${sessionId} completed`;
      await markRun(runId, "success", summary);
       
      await addMemory({
        scope: "workspace",
        cwd,
        title: `Automation Run: ${automation.name}`,
        body: `${summary} (${new Date().toLocaleString()})`,
        tags: ["Automation"],
      }).catch(() => undefined);
    } catch (error) {
      await markRun(runId, "failed", String(error).slice(0, 500));
      throw error;
    }
    return runId;
  }

  startAutomationScheduler(async (automation, runId) => {
    await executeAutomation(automation, runId);
  });
}
