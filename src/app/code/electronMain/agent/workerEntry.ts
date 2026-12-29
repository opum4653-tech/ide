/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { ObservationalMemoryRecord } from "@app/storage";
import { countTextTokens } from "../../../platform/agent/node/context/tokenCount";
import type { BrainOmProgress, BrainSignalKind } from "../../../platform/agent/common/brainTypes";
import { setActiveEditorContext } from "../../../platform/agent/node/context/envSnapshot";
import {
  isAgentWorkerProcess,
  pushWorkerCasdoorSnapshot,
  readWorkerCachedCasdoorStatus,
  readWorkerCachedCasdoorToken,
  setWorkerMainBridge,
  subscribeWorkerCasdoorStatus,
} from "./workerBridge";
import {
  createEmptyWorkerStateMirror,
  type MainToWorkerMessage,
  type WorkerBridgeOp,
  type WorkerStateMirror,
  type WorkerToMainMessage,
} from "./workerProtocol";

export interface WorkerPortLike {
  postMessage(message: unknown): void;
  on?(event: string, listener: (...args: any[]) => void): void;
  off?(event: string, listener: (...args: any[]) => void): void;
  once?(event: string, listener: (...args: any[]) => void): void;
  start?(): void;
}

const VALID_SIGNAL_KINDS = new Set<BrainSignalKind>([
  "user",
  "state",
  "reactive",
  "notification",
]);

function toOmProgress(record: ObservationalMemoryRecord | undefined): BrainOmProgress | null {
  if (!record) return null;
  return {
    scopeKey: record.scopeKey,
    generationCount: record.generationCount,
    pendingTokens: record.pendingMessageTokens,
    bufferedChunks: record.bufferedChunks.length,
    activeObservationTokens: countTextTokens(record.activeObservations),
    isObserving: Boolean(record.flags.isObserving),
    isReflecting: Boolean(record.flags.isReflecting),
    isBuffering: Boolean(record.flags.isBufferingObservation),
    ...(record.lastObservedAt ? { lastObservedAt: record.lastObservedAt } : {}),
  };
}

export function sanitizeForWorkerClone(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (
    value === null ||
    value === undefined ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return value;
  }
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "function" || typeof value === "symbol") return undefined;
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
      code: (value as { code?: unknown }).code,
    };
  }
  if (depth >= 12) return undefined;
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeForWorkerClone(item, depth + 1, seen));
  }
  if (value instanceof Map) {
    return Object.fromEntries(
      Array.from(value.entries()).map(([k, v]) => [String(k), sanitizeForWorkerClone(v, depth + 1, seen)]),
    );
  }
  if (value instanceof Set) {
    return Array.from(value.values()).map((v) => sanitizeForWorkerClone(v, depth + 1, seen));
  }
  if (Buffer.isBuffer(value) || ArrayBuffer.isView(value)) {
    return value;
  }
  if (typeof value === "object") {
    if (seen.has(value)) return undefined;
    seen.add(value);
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (key === "signal" || key === "abortSignal" || key === "modelRuntime" || key === "context") continue;
      const sanitized = sanitizeForWorkerClone(entry, depth + 1, seen);
      if (sanitized !== undefined) out[key] = sanitized;
    }
    return out;
  }
  return String(value);
}

export async function startAgentWorker(portOverride?: WorkerPortLike): Promise<{ dispose: () => Promise<void> }> {
  const rawPort = portOverride ?? (process as unknown as { parentPort?: WorkerPortLike }).parentPort;
  if (!rawPort) {
    throw new Error("Agent worker requires Electron parentPort or an explicit port");
  }
  rawPort.start?.();

  const post = (msg: WorkerToMainMessage): void => {
    try {
      rawPort.postMessage(msg);
    } catch {
      rawPort.postMessage(sanitizeForWorkerClone(msg));
    }
  };

  const pendingBridgeCalls = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  const invokeMainBridge = <T = unknown>(op: WorkerBridgeOp, args: unknown[] = []): Promise<T> => {
    const id = randomUUID();
    return new Promise<T>((resolve, reject) => {
      pendingBridgeCalls.set(id, {
        resolve: resolve as (v: unknown) => void,
        reject,
      });
      post({
        kind: "bridgeInvoke",
        id,
        op,
        args: (sanitizeForWorkerClone(args) as unknown[]) ?? [],
      });
    });
  };

  setWorkerMainBridge({
    getCasdoorStatusSync: readWorkerCachedCasdoorStatus,
    getCasdoorAccessTokenSync: readWorkerCachedCasdoorToken,
    onCasdoorStatusChange: subscribeWorkerCasdoorStatus,
    casdoorResourceCall: <T = unknown>(method: string, ...args: unknown[]) =>
      invokeMainBridge<T>("casdoorResource", [method, ...args]),
    externalBrowserAction: (actionName, params) =>
      invokeMainBridge<Record<string, unknown>>("externalBrowserAction", [actionName, params]),
    computerUseAction: (op, params) =>
      invokeMainBridge<unknown>("computerUseAction", [op, params]),
    openExternal: (url) => invokeMainBridge<void>("openExternal", [url]),
    relaunchApp: () => invokeMainBridge<void>("appRelaunch", []),
    confirmQuit: (activeCount) => invokeMainBridge<"wait" | "kill">("quitConfirm", [activeCount]),
  });

  const { installAgentHostAdapter } = await import("./agentHostAdapter");
  installAgentHostAdapter();

  const logsDir = process.env.APP_LOGS_DIR?.trim();
  const [
    { createHostLogger },
    { agentHost, state: hostState, bindRendererEventEmitter },
    { getBrainController, getBrainStorage, toGoalView, recordSessionUsageSample },
    { createNinsorModelInvoker },
    { listFileSnapshots, restoreFileSnapshots },
    { getSharedTaskService },
    { updateAgentRuntimeConfig },
  ] = await Promise.all([
    import("../../../platform/agent/node/agent/agentLog"),
    import("../../../platform/agent/node/agent/agentHost"),
    import("../../../platform/agent/node/brain"),
    import("../../../platform/agent/node/providers/modelAdapter"),
    import("../../../platform/agent/node/sessions/rewindSnapshot"),
    import("../../../platform/agent/node/agent/taskService"),
    import("../../../platform/agent/node/agent/agentRuntimeConfig"),
  ]);

  if (logsDir) {
    try {
      createHostLogger(join(logsDir, "app.log"));
    } catch {
      // Ignore optional file logging setup errors in worker environments
    }
  }

  const scopedInvoker = createNinsorModelInvoker({
    getModelRuntime: () => agentHost.getModelRuntime(),
    getFallbackModel: () => hostState.model ?? undefined,
  });

  let cachedPluginSnapshot: unknown = null;
  let pluginSnapshotInFlight = false;
  const refreshPluginSnapshotAsync = () => {
    if (pluginSnapshotInFlight || !hostState.profileOptions) return;
    pluginSnapshotInFlight = true;
    void Promise.resolve(agentHost.pluginSnapshot())
      .then((snap) => {
        cachedPluginSnapshot = sanitizeForWorkerClone(snap);
      })
      .catch(() => undefined)
      .finally(() => {
        pluginSnapshotInFlight = false;
      });
  };

  const buildMirror = (): WorkerStateMirror => {
    const mirror = createEmptyWorkerStateMirror();
    try {
      const activeSession = agentHost.getSession() as
        | {
            sessionId?: string;
            sessionFile?: string;
            cwd?: string;
            isStreaming?: boolean;
            thinkingLevel?: string;
            autoCompactionEnabled?: boolean;
            autoRetryEnabled?: boolean;
            steeringMode?: string;
            followUpMode?: string;
            messages?: unknown[];
          }
        | null;
      const model = agentHost.getModel() as
        | {
            provider?: string;
            id?: string;
            name?: string;
            reasoning?: boolean;
            contextWindow?: number;
            maxTokens?: number;
            api?: string;
            baseUrl?: string;
          }
        | undefined;
      mirror.cwd = agentHost.getCwd();
      mirror.initialized = Boolean(hostState.session || hostState.modelRuntime);
      mirror.busy = Boolean(hostState.hasBusySession?.() || activeSession?.isStreaming);
      mirror.extensionsBound = Boolean(agentHost.extensionsBound);
      mirror.session = activeSession
        ? {
            sessionId: activeSession.sessionId,
            sessionFile: activeSession.sessionFile,
            cwd: activeSession.cwd,
            isStreaming: Boolean(activeSession.isStreaming),
            thinkingLevel: activeSession.thinkingLevel,
            autoCompactionEnabled: activeSession.autoCompactionEnabled,
            autoRetryEnabled: activeSession.autoRetryEnabled,
            steeringMode: activeSession.steeringMode,
            followUpMode: activeSession.followUpMode,
          }
        : null;
      mirror.model = model && model.provider && model.id
        ? {
            provider: model.provider,
            id: model.id,
            name: model.name,
            reasoning: model.reasoning,
            contextWindow: model.contextWindow,
            maxTokens: model.maxTokens,
            api: model.api,
            baseUrl: model.baseUrl,
          }
        : null;
      mirror.availableThinkingLevels = [...agentHost.getAvailableThinkingLevels()];
      mirror.currentAgentPreset = agentHost.currentAgentPreset();
      mirror.mcpStatus = (sanitizeForWorkerClone(agentHost.mcpStatus()) as unknown[]) ?? [];
      mirror.mcpCapabilityGovernance = sanitizeForWorkerClone(agentHost.mcpCapabilityGovernance());
      mirror.plugins = (sanitizeForWorkerClone(agentHost.listPlugins()) as unknown[]) ?? [];
      refreshPluginSnapshotAsync();
      mirror.pluginSnapshot = cachedPluginSnapshot;
      mirror.pluginReadiness = sanitizeForWorkerClone(agentHost.pluginReadiness());
      mirror.commands = (sanitizeForWorkerClone(agentHost.listCommands()) as unknown[]) ?? [];
      mirror.tools = (sanitizeForWorkerClone(agentHost.listTools()) as unknown[]) ?? [];
      const wsReg = agentHost.getContext()?.get("workspaceRegistry") as
        | { archivedSessionIds?: readonly string[] }
        | undefined;
      mirror.archivedSessionIds = [...(wsReg?.archivedSessionIds ?? [])];
      const loadedIds = new Set<string>();
      if (activeSession?.sessionId) loadedIds.add(activeSession.sessionId);
      const rawSessionMap = (hostState as unknown as { sessionMap?: Map<string, unknown>; loadedSessions?: Map<string, unknown> });
      for (const k of rawSessionMap.sessionMap?.keys() ?? []) loadedIds.add(k);
      for (const k of rawSessionMap.loadedSessions?.keys() ?? []) loadedIds.add(k);
      mirror.loadedSessionIds = [...loadedIds];
      mirror.pendingUiRequestIds = [...(hostState.pendingUiRequests?.keys() ?? [])];
      const stats = agentHost.getSessionStats(activeSession?.sessionId);
      if (stats) {
        mirror.sessionStats = {
          totalMessages: Number(stats.totalMessages ?? 0),
          inputTokens: Number(stats.inputTokens ?? 0),
          outputTokens: Number(stats.outputTokens ?? 0),
          totalTokens: Number(stats.totalTokens ?? 0),
        };
      }
    } catch {
      // Return partial mirror cleanly
    }
    return mirror;
  };

  let mirrorTimer: ReturnType<typeof setTimeout> | null = null;
  const scheduleMirrorPush = (immediate = false) => {
    if (immediate) {
      if (mirrorTimer) {
        clearTimeout(mirrorTimer);
        mirrorTimer = null;
      }
      post({ kind: "event", channel: "state", data: buildMirror() });
      return;
    }
    if (mirrorTimer) return;
    mirrorTimer = setTimeout(() => {
      mirrorTimer = null;
      post({ kind: "event", channel: "state", data: buildMirror() });
    }, 32);
  };

  const unsubSession = agentHost.onEvent((event) => {
    post({ kind: "event", channel: "session", data: sanitizeForWorkerClone(event) });
    const eventType = (event as { type?: unknown } | undefined)?.type;
    if (eventType === "message_update") return;
    if (
      eventType === "agent_start" ||
      eventType === "agent_end" ||
      eventType === "turn_end" ||
      eventType === "session_loaded"
    ) {
      scheduleMirrorPush(true);
    } else {
      scheduleMirrorPush(false);
    }
  });
  const unsubPlugin = agentHost.onPluginEvent((event) => {
    post({ kind: "event", channel: "plugin", data: sanitizeForWorkerClone(event) });
    const evType = (event as { type?: unknown } | undefined)?.type;
    scheduleMirrorPush(evType === "session/permission" || evType === "session/question");
  });
  const unbindRenderer = bindRendererEventEmitter((channel, payload) => {
    post({
      kind: "event",
      channel: "renderer",
      rendererChannel: channel,
      data: sanitizeForWorkerClone(payload),
    });
  });

  const activeAbortControllers = new Map<string, AbortController>();

  const handleBrainInvoke = async (method: string, args: unknown[]): Promise<unknown> => {
    if (method === "approvePlanTransition") {
      const payload = (args[0] ?? {}) as { sessionId?: string };
      const brain = getBrainController();
      if (!brain) return { ok: true };
      const sid = payload.sessionId ?? agentHost.getSession()?.sessionId ?? "default";
      const ninsorAgentApi = agentHost.getContext()?.get?.("ninsorAgentExtensionApi");
      brain.setMode(sid, "build", ninsorAgentApi as never);
      const resumed = await brain.planWorkflow
        .resumeLatestForThread(sid, { decision: "approved" })
        .catch(() => null);
      if (!resumed) {
        const planCtrl = agentHost.getContext()?.get?.("plan") as
          | { getPlan?: (s: string) => Promise<{ planText?: string }> }
          | undefined;
        const planState = await planCtrl?.getPlan?.(sid).catch(() => undefined);
        if (planState?.planText?.trim()) {
          await brain.planApproval
            .onPlanApproved({ threadId: sid, planText: planState.planText, startAsGoal: true })
            .catch(() => undefined);
        }
      }
      return { ok: true };
    }
    if (method === "revisePlanTransition") {
      const payload = (args[0] ?? {}) as { sessionId?: string; feedback?: string };
      const brain = getBrainController();
      if (!brain) return { ok: true };
      const sid = payload.sessionId ?? agentHost.getSession()?.sessionId ?? "default";
      await brain.planWorkflow
        .resumeLatestForThread(sid, { decision: "revise", feedback: payload.feedback ?? "" })
        .catch(() => null);
      return { ok: true };
    }
    if (method === "rejectPlanTransition") {
      const payload = (args[0] ?? {}) as { sessionId?: string };
      const brain = getBrainController();
      if (!brain) return { ok: true };
      const sid = payload.sessionId ?? agentHost.getSession()?.sessionId ?? "default";
      await brain.planWorkflow
        .resumeLatestForThread(sid, { decision: "rejected" })
        .catch(() => null);
      return { ok: true };
    }

    await agentHost.waitUntilReady();
    const arg = (args[0] ?? {}) as Record<string, any>;
    const threadId = typeof arg.threadId === "string" && arg.threadId.trim()
      ? arg.threadId.trim()
      : agentHost.getSession()?.sessionId;

    if (method === "omProgress") {
      if (!threadId) throw new Error("Brain session threadId is required.");
      const storage = await getBrainStorage();
      return toOmProgress(storage.observationalMemory.getHeadRecord(`thread:${threadId}`));
    }
    if (method === "listWorkflows") {
      const storage = await getBrainStorage();
      return storage.workflows.listRecoverableRuns(typeof arg.threadId === "string" ? arg.threadId : undefined);
    }
    if (method === "listScores") {
      const storage = await getBrainStorage();
      return storage.ops.listScores({
        scorerId: typeof arg.scorerId === "string" ? arg.scorerId : undefined,
        sessionId: typeof arg.sessionId === "string" ? arg.sessionId : undefined,
        limit: typeof arg.limit === "number" ? arg.limit : 100,
      });
    }
    if (method === "listBackgroundTasks") {
      const storage = await getBrainStorage();
      const filterTid = typeof arg.threadId === "string" && arg.threadId.trim() ? arg.threadId.trim() : undefined;
      const active = storage.ops.listActiveTasksForAdoption();
      return filterTid ? active.filter((t) => t.threadId === filterTid) : active;
    }

    const brain = getBrainController();
    if (!brain) throw new Error("Brain controller is not initialized.");
    if (!threadId && !["listBranches", "listSchedules", "scheduleCancel", "cancelBackgroundTask"].includes(method)) {
      throw new Error("Brain session threadId is required.");
    }
    switch (method) {
      case "goalStatus": {
        const goal = brain.goalStore.getObjective(threadId!);
        return goal ? toGoalView(goal) : null;
      }
      case "goalCreate": {
        const entry = await brain.goalStore.setObjective(threadId!, {
          objective: String(arg.objective ?? "").trim(),
          maxRuns: typeof arg.maxRuns === "number" ? arg.maxRuns : undefined,
        });
        return toGoalView(entry.value);
      }
      case "goalPause": {
        const paused = await brain.goalStore.pauseObjective(threadId!, typeof arg.reason === "string" ? arg.reason : undefined);
        return paused ? toGoalView(paused) : null;
      }
      case "goalResume": {
        const resumed = await brain.goalStore.resumeObjective(threadId!, {
          maxRuns: typeof arg.maxRuns === "number" ? arg.maxRuns : undefined,
        });
        return resumed ? toGoalView(resumed) : null;
      }
      case "goalClear":
        return { cleared: await brain.goalStore.clearObjective(threadId!) };
      case "listBranches":
        return brain.threadBranches.listBranches(String(arg.parentThreadId ?? ""));
      case "sendSignal": {
        const category = String(arg.category ?? "");
        if (!VALID_SIGNAL_KINDS.has(category as BrainSignalKind)) {
          throw new Error(`Invalid signal category: ${category}`);
        }
        return brain.signalLane.sendSignal({
          threadId: threadId!,
          category: category as BrainSignalKind,
          contents: String(arg.contents ?? ""),
          cacheKey: typeof arg.cacheKey === "string" ? arg.cacheKey : undefined,
          transient: arg.transient === true,
        });
      }
      case "listSchedules":
        return brain.schedules.list();
      case "scheduleAdd":
        return brain.schedules.schedule({
          threadId: threadId!,
          label: String(arg.label ?? ""),
          intervalMs: typeof arg.intervalMs === "number" ? arg.intervalMs : 60_000,
          oneShot: Boolean(arg.oneShot),
          prompt: String(arg.prompt ?? ""),
        });
      case "scheduleCancel":
        return { cancelled: brain.schedules.cancel(String(arg.id ?? "")) };
      case "cancelBackgroundTask":
        return { cancelled: await brain.backgroundTasks.cancelTask(String(arg.taskId ?? "")) };
      case "triggerDream": {
        const { runMemoryReflectionConsolidation } = await import("../../../platform/agent/node/brain/memory/reflectionJob");
        const activeSession = agentHost.getSession();
        const cwd = (typeof arg.cwd === "string" && arg.cwd) || (activeSession as { cwd?: string } | undefined)?.cwd || process.cwd();
        return runMemoryReflectionConsolidation({
          knowledge: brain.knowledge,
          workingMemory: brain.workingMemory,
          cwd,
          threadId: threadId!,
          sessionId: threadId!,
        });
      }
      default:
        throw new Error(`Unsupported brain worker method: ${method}`);
    }
  };

  const handleInvoke = async (id: string, method: string, args: unknown[]): Promise<unknown> => {
    if (method === "__abortCall") {
      const targetId = String(args[0] ?? "");
      activeAbortControllers.get(targetId)?.abort();
      return { ok: true };
    }
    if (method === "__stateMirror") return buildMirror();
    if (method === "__brain") {
      return handleBrainInvoke(String(args[0] ?? ""), Array.isArray(args[1]) ? args[1] : []);
    }
    if (method === "__restorePromptSnapshots") {
      return restoreFileSnapshots(hostState, String(args[0] ?? ""), String(args[1] ?? ""));
    }
    if (method === "__listFileSnapshots") {
      await getBrainStorage().catch(() => undefined);
      return listFileSnapshots(String(args[0] ?? ""));
    }
    if (method === "__tasksCall") {
      const op = String(args[0] ?? "");
      const opArgs = Array.isArray(args[1]) ? args[1] : [];
      const service = getSharedTaskService();
      switch (op) {
        case "list":
          return service.list(String(opArgs[0] ?? ""));
        case "add":
          return service.add(String(opArgs[0] ?? ""), String(opArgs[1] ?? ""));
        case "update":
          return service.update(
            String(opArgs[0] ?? ""),
            String(opArgs[1] ?? ""),
            (opArgs[2] && typeof opArgs[2] === "object" ? opArgs[2] : {}) as { status?: string },
          );
        case "remove":
          await service.remove(String(opArgs[0] ?? ""), String(opArgs[1] ?? ""));
          return { ok: true };
        case "clear":
          await service.clear(String(opArgs[0] ?? ""));
          return { ok: true };
        default:
          throw new Error(`Unsupported task worker op: ${op}`);
      }
    }
    if (method === "__completeScoped") {
      const req = (args[0] ?? {}) as {
        role?: string;
        systemPrompt: string;
        userPrompt: string;
        maxTokens?: number;
        temperature?: number;
        feature?: string;
      };
      const allowedRole =
        req.role === "coordinator" ||
        req.role === "explore" ||
        req.role === "worker" ||
        req.role === "browser" ||
        req.role === "fast"
          ? req.role
          : "fast";
      const started = Date.now();
      const out = await scopedInvoker({
        role: allowedRole,
        systemPrompt: req.systemPrompt,
        userPrompt: req.userPrompt,
      });
      const sid = agentHost.getSession()?.sessionId;
      if (sid && out) {
        const model = agentHost.getModel();
        recordSessionUsageSample({
          sessionId: sid,
          category: "inline",
          modelId: model?.id,
          latencyMs: Math.max(0, Date.now() - started),
        });
      }
      return out;
    }
    if (method === "__contextCall") {
      const ctxKey = String(args[0] ?? "");
      const member = String(args[1] ?? "");
      const callArgs = Array.isArray(args[2]) ? args[2] : [];
      const service = agentHost.getContext()?.get(ctxKey) as Record<string, unknown> | undefined;
      if (!service) return undefined;
      const target = service[member];
      if (typeof target === "function") {
        return await (target as (...a: unknown[]) => unknown)(...callArgs);
      }
      return target;
    }
    if (method === "__getSessionSafe") {
      const requestedId = typeof args[0] === "string" ? args[0] : undefined;
      const rawSession = agentHost.getSession(requestedId) as Record<string, unknown> | null;
      if (!rawSession) return null;
      return sanitizeForWorkerClone({
        sessionId: rawSession.sessionId,
        sessionFile: rawSession.sessionFile,
        cwd: rawSession.cwd,
        isStreaming: rawSession.isStreaming,
        thinkingLevel: rawSession.thinkingLevel,
        autoCompactionEnabled: rawSession.autoCompactionEnabled,
        autoRetryEnabled: rawSession.autoRetryEnabled,
        steeringMode: rawSession.steeringMode,
        followUpMode: rawSession.followUpMode,
        messages: rawSession.messages,
      });
    }

    const fn = (agentHost as unknown as Record<string, unknown>)[method];
    if (typeof fn !== "function") {
      return fn;
    }

    const controller = new AbortController();
    activeAbortControllers.set(id, controller);
    try {
      const preparedArgs = args.map((item) => {
        if (item && typeof item === "object" && (item as { __withSignal?: boolean }).__withSignal === true) {
          const clone = { ...(item as Record<string, unknown>) };
          delete clone.__withSignal;
          clone.signal = controller.signal;
          return clone;
        }
        return item;
      });
      return await (fn as (...a: unknown[]) => unknown)(...preparedArgs);
    } finally {
      activeAbortControllers.delete(id);
    }
  };

  let shuttingDown = false;
  const disposeWorker = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    if (mirrorTimer) {
      clearTimeout(mirrorTimer);
      mirrorTimer = null;
    }
    unsubSession();
    unsubPlugin();
    unbindRenderer();
    for (const ac of activeAbortControllers.values()) ac.abort();
    activeAbortControllers.clear();
    for (const pending of pendingBridgeCalls.values()) {
      pending.reject(new Error("Agent worker shutting down"));
    }
    pendingBridgeCalls.clear();
    await agentHost.dispose().catch(() => undefined);
  };

  const onMessage = (rawEvent: unknown) => {
    const raw =
      rawEvent && typeof rawEvent === "object" && "data" in rawEvent
        ? (rawEvent as { data: unknown }).data
        : rawEvent;
    const msg = raw as MainToWorkerMessage | undefined;
    if (!msg || typeof msg !== "object" || typeof msg.kind !== "string") return;

    if (msg.kind === "bridgeResolve") {
      const pending = pendingBridgeCalls.get(msg.id);
      if (!pending) return;
      pendingBridgeCalls.delete(msg.id);
      if (msg.ok) pending.resolve(msg.value);
      else pending.reject(new Error(msg.error ?? "Main bridge call failed"));
      return;
    }

    if (msg.kind === "casdoorSync") {
      pushWorkerCasdoorSnapshot(msg.status, msg.accessToken);
      return;
    }

    if (msg.kind === "runtimeConfigSync") {
      if (msg.config && typeof msg.config === "object") {
        updateAgentRuntimeConfig(msg.config as never);
      }
      return;
    }

    if (msg.kind === "editorContextSync") {
      if (msg.context && typeof msg.context === "object") {
        setActiveEditorContext(msg.context as never);
      }
      return;
    }

    if (msg.kind === "shutdown") {
      void disposeWorker().finally(() => {
        if (!portOverride && isAgentWorkerProcess()) process.exit(0);
      });
      return;
    }

    if (msg.kind === "invoke") {
      void handleInvoke(msg.id, msg.method, msg.args ?? [])
        .then((value) => {
          post({
            kind: "resolve",
            id: msg.id,
            ok: true,
            value: sanitizeForWorkerClone(value),
            state: buildMirror(),
          });
        })
        .catch((err) => {
          const message = err instanceof Error ? err.message : String(err);
          const code = err instanceof Error ? (err as { code?: string }).code : undefined;
          post({
            kind: "resolve",
            id: msg.id,
            ok: false,
            error: message,
            ...(typeof code === "string" ? { code } : {}),
            state: buildMirror(),
          });
        });
    }
  };

  rawPort.on?.("message", onMessage);
  post({ kind: "ready", state: buildMirror() });

  return { dispose: disposeWorker };
}

if (isAgentWorkerProcess() && (process as unknown as { parentPort?: WorkerPortLike }).parentPort) {
  startAgentWorker().catch((err) => {
    const message = err instanceof Error ? err.stack || err.message : String(err);
    try {
      (process as unknown as { parentPort?: WorkerPortLike }).parentPort?.postMessage({
        kind: "fatal",
        error: message,
      });
    } catch {
      // ignore post failure on fatal startup crash
    }
    console.error("[agent-worker] fatal startup error:", err);
    process.exit(1);
  });
}
