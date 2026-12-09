/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain } from "electron";

import { ProxyChannel } from "../../../../../base/parts/ipc/common/ipc";
import { registerIpcChannel } from "../../../ipc/channelRouter";
import { assertMainFrameSender } from "../../../ipc/senderValidation";
import {
  optionalFiniteInteger,
  optionalString,
  recordValue,
  requiredString,
} from "../../../ipc/validation";
import { getBrainController, getBrainStorage, toGoalView } from "../brain";

import type { AgentHostIpcDeps } from "./agentHostDeps";
import type { ObservationalMemoryRecord } from "@app/storage";
import type { BrainOmProgress, BrainSignalKind } from "../../../../../platform/agent/common/brainTypes";

let brainChannelRegistered = false;

function resolveThreadId(deps: AgentHostIpcDeps, rawThreadId?: string): string {
  if (rawThreadId?.trim()) return rawThreadId.trim();
  const activeSession = deps.agentHost.getSession();
  return activeSession?.sessionId ?? "default";
}

function parseOptionalMaxRuns(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  return optionalFiniteInteger(value, "maxRuns", 50, 1, 500);
}

function parseSignalCategory(value: unknown): BrainSignalKind {
  const category = requiredString(value, "category");
  if (category !== "user" && category !== "state" && category !== "reactive" && category !== "notification") {
    throw new Error(`Invalid signal category: ${category}`);
  }
  return category;
}

function toOmProgress(record: ObservationalMemoryRecord | undefined): BrainOmProgress | null {
  if (!record) return null;
  return {
    scopeKey: record.scopeKey,
    generationCount: record.generationCount,
    pendingTokens: record.pendingMessageTokens,
    bufferedChunks: record.bufferedChunks.length,
    activeObservationTokens: Math.ceil(record.activeObservations.length / 4),
    isObserving: Boolean(record.flags.isObserving),
    isReflecting: Boolean(record.flags.isReflecting),
    isBuffering: Boolean(record.flags.isBufferingObservation),
    ...(record.lastObservedAt ? { lastObservedAt: record.lastObservedAt } : {}),
  };
}

export function registerBrainIpc(deps: AgentHostIpcDeps): void {
  const { ensureAgentHost } = deps;

  const resolveBrain = async () => {
    await ensureAgentHost();
    const controller = getBrainController();
    if (!controller) {
      throw new Error("Brain controller is not initialized.");
    }
    return controller;
  };

  const brainService = {
    async goalStatus(arg?: { threadId?: string }) {
      const brain = await resolveBrain();
      const threadId = resolveThreadId(deps, optionalString(arg?.threadId, "threadId"));
      const goal = brain.goalStore.getObjective(threadId);
      return goal ? toGoalView(goal) : null;
    },
    async goalCreate(arg: { threadId?: string; objective: unknown; maxRuns?: unknown }) {
      const brain = await resolveBrain();
      const threadId = resolveThreadId(deps, optionalString(arg?.threadId, "threadId"));
      const entry = await brain.goalStore.setObjective(threadId, {
        objective: requiredString(arg?.objective, "objective"),
        maxRuns: parseOptionalMaxRuns(arg?.maxRuns),
      });
      return toGoalView(entry.value);
    },
    async goalPause(arg?: { threadId?: string; reason?: string }) {
      const brain = await resolveBrain();
      const threadId = resolveThreadId(deps, optionalString(arg?.threadId, "threadId"));
      const paused = await brain.goalStore.pauseObjective(threadId, optionalString(arg?.reason, "reason"));
      return paused ? toGoalView(paused) : null;
    },
    async goalResume(arg?: { threadId?: string; maxRuns?: unknown }) {
      const brain = await resolveBrain();
      const threadId = resolveThreadId(deps, optionalString(arg?.threadId, "threadId"));
      const resumed = await brain.goalStore.resumeObjective(threadId, {
        maxRuns: parseOptionalMaxRuns(arg?.maxRuns),
      });
      return resumed ? toGoalView(resumed) : null;
    },
    async goalClear(arg?: { threadId?: string }) {
      const brain = await resolveBrain();
      const threadId = resolveThreadId(deps, optionalString(arg?.threadId, "threadId"));
      return { cleared: await brain.goalStore.clearObjective(threadId) };
    },
    async omProgress(arg?: { threadId?: string }) {
      const storage = await getBrainStorage();
      const threadId = resolveThreadId(deps, optionalString(arg?.threadId, "threadId"));
      return toOmProgress(storage.observationalMemory.getHeadRecord(`thread:${threadId}`));
    },
    async listWorkflows(arg?: { threadId?: string }) {
      const storage = await getBrainStorage();
      return storage.workflows.listRecoverableRuns(optionalString(arg?.threadId, "threadId"));
    },
    async listBranches(arg: { parentThreadId: unknown }) {
      const brain = await resolveBrain();
      return brain.threadBranches.listBranches(requiredString(arg?.parentThreadId, "parentThreadId"));
    },
    async sendSignal(arg: {
      threadId?: string;
      category: unknown;
      contents: unknown;
      cacheKey?: string;
      transient?: boolean;
    }) {
      const brain = await resolveBrain();
      return brain.signalLane.sendSignal({
        threadId: resolveThreadId(deps, optionalString(arg?.threadId, "threadId")),
        category: parseSignalCategory(arg?.category),
        contents: requiredString(arg?.contents, "contents"),
        cacheKey: optionalString(arg?.cacheKey, "cacheKey"),
        transient: typeof arg?.transient === "boolean" ? arg.transient : undefined,
      });
    },
    async listScores(arg?: { scorerId?: string; sessionId?: string; limit?: unknown }) {
      const storage = await getBrainStorage();
      return storage.ops.listScores({
        scorerId: optionalString(arg?.scorerId, "scorerId"),
        sessionId: optionalString(arg?.sessionId, "sessionId"),
        limit: optionalFiniteInteger(arg?.limit, "limit", 100, 1, 500),
      });
    },
    async listSchedules() {
      const brain = await resolveBrain();
      return brain.schedules.list();
    },
    async scheduleAdd(arg: { threadId?: string; label: unknown; intervalMs: unknown; oneShot?: boolean; prompt: unknown }) {
      const brain = await resolveBrain();
      const threadId = resolveThreadId(deps, optionalString(arg?.threadId, "threadId"));
      return brain.schedules.schedule({
        threadId,
        label: requiredString(arg?.label, "label"),
        intervalMs: optionalFiniteInteger(arg?.intervalMs, "intervalMs", 60_000, 50, 86_400_000),
        oneShot: Boolean(arg?.oneShot),
        prompt: requiredString(arg?.prompt, "prompt"),
      });
    },
    async scheduleCancel(arg: { id: unknown }) {
      const brain = await resolveBrain();
      return { cancelled: brain.schedules.cancel(requiredString(arg?.id, "id")) };
    },
    async listBackgroundTasks(arg?: { threadId?: string; limit?: unknown }) {
      const storage = await getBrainStorage();
      const threadId = optionalString(arg?.threadId, "threadId");
      const active = storage.ops.listActiveTasksForAdoption();
      return threadId ? active.filter((t) => t.threadId === threadId) : active;
    },
    async cancelBackgroundTask(arg: { taskId: unknown }) {
      const brain = await resolveBrain();
      return { cancelled: await brain.backgroundTasks.cancelTask(requiredString(arg?.taskId, "taskId")) };
    },
    async triggerDream(arg?: { cwd?: string; threadId?: string }) {
      const brain = await resolveBrain();
      const { runMemoryReflectionConsolidation } = await import("../brain/memory/reflectionJob");
      const activeSession = deps.agentHost.getSession();
      const cwd = optionalString(arg?.cwd, "cwd") || (activeSession as { cwd?: string } | undefined)?.cwd || process.cwd();
      const threadId = resolveThreadId(deps, optionalString(arg?.threadId, "threadId"));
      return runMemoryReflectionConsolidation({
        knowledge: brain.knowledge,
        workingMemory: brain.workingMemory,
        cwd,
        threadId,
        sessionId: threadId,
      });
    },
  };

  if (!brainChannelRegistered) {
    brainChannelRegistered = true;
    registerIpcChannel("brain", ProxyChannel.fromService(brainService));
  }

  const parseOptionalPayload = (raw: unknown, label: string) => (raw ? recordValue(raw, label) : {});

  ipcMain.handle("agent:brain-goal-status", async (e, raw?: unknown) => {
    assertMainFrameSender(e, deps.getWindow, "agent:brain-goal-status");
    return brainService.goalStatus(parseOptionalPayload(raw, "agent:brain-goal-status payload") as { threadId?: string });
  });
  ipcMain.handle("agent:brain-goal-create", async (e, raw: unknown) => {
    assertMainFrameSender(e, deps.getWindow, "agent:brain-goal-create");
    return brainService.goalCreate(
      recordValue(raw, "agent:brain-goal-create payload") as { threadId?: string; objective: unknown; maxRuns?: unknown },
    );
  });
  ipcMain.handle("agent:brain-goal-pause", async (e, raw?: unknown) => {
    assertMainFrameSender(e, deps.getWindow, "agent:brain-goal-pause");
    return brainService.goalPause(
      parseOptionalPayload(raw, "agent:brain-goal-pause payload") as { threadId?: string; reason?: string },
    );
  });
  ipcMain.handle("agent:brain-goal-resume", async (e, raw?: unknown) => {
    assertMainFrameSender(e, deps.getWindow, "agent:brain-goal-resume");
    return brainService.goalResume(
      parseOptionalPayload(raw, "agent:brain-goal-resume payload") as { threadId?: string; maxRuns?: unknown },
    );
  });
  ipcMain.handle("agent:brain-goal-clear", async (e, raw?: unknown) => {
    assertMainFrameSender(e, deps.getWindow, "agent:brain-goal-clear");
    return brainService.goalClear(parseOptionalPayload(raw, "agent:brain-goal-clear payload") as { threadId?: string });
  });
  ipcMain.handle("agent:brain-om-progress", async (e, raw?: unknown) => {
    assertMainFrameSender(e, deps.getWindow, "agent:brain-om-progress");
    return brainService.omProgress(parseOptionalPayload(raw, "agent:brain-om-progress payload") as { threadId?: string });
  });
  ipcMain.handle("agent:brain-workflows", async (e, raw?: unknown) => {
    assertMainFrameSender(e, deps.getWindow, "agent:brain-workflows");
    return brainService.listWorkflows(parseOptionalPayload(raw, "agent:brain-workflows payload") as { threadId?: string });
  });
  ipcMain.handle("agent:brain-branches", async (e, raw: unknown) => {
    assertMainFrameSender(e, deps.getWindow, "agent:brain-branches");
    return brainService.listBranches(recordValue(raw, "agent:brain-branches payload") as { parentThreadId: unknown });
  });
  ipcMain.handle("agent:brain-signal", async (e, raw: unknown) => {
    assertMainFrameSender(e, deps.getWindow, "agent:brain-signal");
    return brainService.sendSignal(
      recordValue(raw, "agent:brain-signal payload") as {
        threadId?: string;
        category: unknown;
        contents: unknown;
        cacheKey?: string;
        transient?: boolean;
      },
    );
  });
  ipcMain.handle("agent:brain-scores", async (e, raw?: unknown) => {
    assertMainFrameSender(e, deps.getWindow, "agent:brain-scores");
    return brainService.listScores(
      parseOptionalPayload(raw, "agent:brain-scores payload") as {
        scorerId?: string;
        sessionId?: string;
        limit?: unknown;
      },
    );
  });
}
