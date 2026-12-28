/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain } from "electron";

import { generateTraceId } from "@app/loggingShared";
import { slotManager } from "../../agent/slotManager";

import {
  hostDispatched,
  hostFailed,
  hostReceived,
} from "../../../../platform/agent/node/agent/agentLog";
import { routeAutoModel } from "../../../../platform/agent/node/providers/agentModelRoutingBridge";
import { enforceEnterpriseModelPolicy } from "../../../../platform/agent/node/agent/billingPolicy";
import {
  assertPolicyModelAllowed,
  optionalString,
  promptContent,
  publicPermissionMode,
  recordValue,
  requiredBoolean,
  requiredString,
  stringValue,
  thinkingLevel,
} from "../validation";
import { completeBackgroundSession } from "../../../../platform/agent/node/sessions/backgroundRegistry";
import { captureMediaParts } from "../../../../platform/agent/node/sessions/mediaLibrary";
import type { AgentHostIpcDeps } from "./agentHostDeps";

const inflightAbortControllers = new Map<string, AbortController>();

function resolveAbortKey(agentHost: AgentHostIpcDeps["agentHost"], sessionId: string | undefined, traceId: string): string {
  return sessionId ?? agentHost.getSession(sessionId)?.sessionId ?? traceId;
}

function beginInflightAbort(key: string): { controller: AbortController; release: () => void } {
  inflightAbortControllers.get(key)?.abort();
  const controller = new AbortController();
  inflightAbortControllers.set(key, controller);
  return {
    controller,
    release: () => {
      if (inflightAbortControllers.get(key) === controller) {
        inflightAbortControllers.delete(key);
      }
    },
  };
}

const awaitExtensionsBound = async (deps: AgentHostIpcDeps): Promise<void> => {
  await deps.agentHost.extensionsBound();
};

async function applyAutoModel(
  deps: AgentHostIpcDeps,
  prompt: string,
  requiresImages: boolean,
  traceId: string,
  sessionId?: string,
): Promise<void> {
  const { agentHost } = deps;
  const catalog = await agentHost.providerCatalog();
  const candidates = catalog.models.map((model) => ({
    providerId: model.providerId,
    modelId: model.modelId,
    contextWindow: model.contextWindow,
    reasoning: model.reasoning,
    input: model.input,
    cost: model.cost
      ? { input: model.cost.input, output: model.cost.output }
      : undefined,
  }));
  const contextTokens = agentHost.getSession(sessionId)
    ? agentHost.getSessionStats(sessionId).inputTokens ?? 0
    : 0;
  const current = agentHost.getModel();
  const route = await routeAutoModel({
    prompt,
    sessionProviderId: current?.provider,
    contextTokens,
    requiresImages,
    candidates,
  });
  const selected = catalog.models.find(
    (model) => model.providerId === route.providerId && model.modelId === route.modelId,
  );
  if (!selected) {
    throw new Error("Model router returned a model outside the configured catalog");
  }

  const modelId = `${route.providerId}/${route.modelId}`;
  await assertPolicyModelAllowed(modelId);
  await enforceEnterpriseModelPolicy(modelId);
  if (current?.provider !== route.providerId || current.id !== route.modelId) {
    await agentHost.setModel(modelId, { traceId, sessionId });
  }
}

export function registerPromptCycleIpc(deps: AgentHostIpcDeps): void {
  const { agentHost, ensureAgentHost } = deps;

  ipcMain.handle("agent:prompt", async (_e, input: string | { sessionId?: string; text: string; traceId?: string; autoMode?: boolean }) => {
    const payload = typeof input === "string" ? undefined : recordValue(input, "agent:prompt payload");
    const sessionId = payload?.sessionId === undefined ? undefined : requiredString(payload.sessionId, "sessionId");
    const text = requiredString(typeof input === "string" ? input : payload?.text, "prompt");
    const traceId = optionalString((typeof input === "string" ? undefined : payload?.traceId), "traceId") ?? generateTraceId();
    if (!slotManager.hasActiveProvider() && slotManager.getSnapshot().status === "disabled") {
      throw new Error("No AI agent attached (standalone workspace mode). Enable an agent in Settings -> Agents.");
    }
    if (slotManager.hasActiveProvider() && !slotManager.hasBuiltinActive()) {
      hostReceived("agent:prompt", traceId, sessionId);
      const result = await slotManager.sendSlotPrompt({
        sessionId,
        cwd: slotManager.getActiveCwd(),
        prompt: text,
      });
      if (!result.ok) throw new Error(result.error ?? "Swapped agent provider failed");
      hostDispatched("agent:prompt", traceId, sessionId);
      return { ok: true, sessionId: result.sessionId };
    }
    await ensureAgentHost();
    const targetSession = agentHost.getSession(sessionId);
    if (sessionId !== undefined && !targetSession) throw new Error(`Pi session is not loaded: ${sessionId}`);
    const activeSessionId = targetSession?.sessionId;
    const autoMode = payload?.autoMode === undefined ? false : requiredBoolean(payload.autoMode, "autoMode");
    hostReceived("agent:prompt", traceId, sessionId);

    const key = resolveAbortKey(agentHost, sessionId ?? activeSessionId, traceId);
    const tracedSessionId = activeSessionId ?? sessionId;
    const { controller, release } = beginInflightAbort(key);
    try {
      await awaitExtensionsBound(deps);
      if (autoMode) await applyAutoModel(deps, text, false, traceId, sessionId);
      await agentHost.prompt(text, { traceId, sessionId, signal: controller.signal });
      if (tracedSessionId) completeBackgroundSession(tracedSessionId, "completed", "Turn finished.");
      hostDispatched("agent:prompt", traceId, sessionId);
      return { ok: true };
    } catch (err) {
      if (tracedSessionId) {
        const message = err instanceof Error ? err.message : String(err);
        const stopped = /abort|cancel/i.test(message);
        completeBackgroundSession(tracedSessionId, stopped ? "stopped" : "failed", message);
      }
      hostFailed("agent:prompt", traceId, err);
      throw err;
    } finally {
      release();
    }
  });
  ipcMain.handle("agent:steer", async (_e, input: { sessionId?: string; text: string; traceId?: string }) => {
    await ensureAgentHost();
    const payload = recordValue(input, "agent:steer payload");
    const sessionId = payload.sessionId === undefined ? undefined : requiredString(payload.sessionId, "sessionId");
    if (sessionId !== undefined && !agentHost.getSession(sessionId)) throw new Error(`Pi session is not loaded: ${sessionId}`);
    const traceId = optionalString(payload.traceId, "traceId") ?? generateTraceId();
    hostReceived("agent:steer", traceId, sessionId);
    try {
      await awaitExtensionsBound(deps);
      await agentHost.steer(requiredString(payload.text, "text"), { traceId, sessionId });
      hostDispatched("agent:steer", traceId, sessionId);
      return { ok: true };
    } catch (err) {
      hostFailed("agent:steer", traceId, err);
      throw err;
    }
  });
  ipcMain.handle("agent:follow-up", async (_e, input: { sessionId?: string; text: string; traceId?: string }) => {
    await ensureAgentHost();
    const payload = recordValue(input, "agent:follow-up payload");
    const sessionId = payload.sessionId === undefined ? undefined : requiredString(payload.sessionId, "sessionId");
    if (sessionId !== undefined && !agentHost.getSession(sessionId)) throw new Error(`Pi session is not loaded: ${sessionId}`);
    const traceId = optionalString(payload.traceId, "traceId") ?? generateTraceId();
    hostReceived("agent:follow-up", traceId, sessionId);
    try {
      await awaitExtensionsBound(deps);
      await agentHost.followUp(requiredString(payload.text, "text"), { traceId, sessionId });
      hostDispatched("agent:follow-up", traceId, sessionId);
      return { ok: true };
    } catch (err) {
      hostFailed("agent:follow-up", traceId, err);
      throw err;
    }
  });
  ipcMain.handle("agent:abort", async (_e, input?: { sessionId?: string; traceId?: string }) => {
    let sessionId: string | undefined;
    const traceId = optionalString(input?.traceId, "traceId") ?? generateTraceId();
    if (input !== undefined) {
      const payload = recordValue(input, "agent:abort payload");
      sessionId = payload.sessionId === undefined ? undefined : requiredString(payload.sessionId, "sessionId");
    }
    if (!slotManager.hasActiveProvider() && slotManager.getSnapshot().status === "disabled") {
      return { ok: true };
    }
    if (slotManager.hasActiveProvider() && !slotManager.hasBuiltinActive()) {
      await slotManager.getActiveProvider()!.cancel(sessionId);
      return { ok: true };
    }
    await ensureAgentHost();
    if (sessionId !== undefined && !agentHost.getSession(sessionId)) throw new Error(`Pi session is not loaded: ${sessionId}`);
    hostReceived("agent:abort", traceId, sessionId);

    const key = resolveAbortKey(agentHost, sessionId, traceId);
    const inflight = inflightAbortControllers.get(key);
    inflight?.abort();
    if (inflight) inflightAbortControllers.delete(key);
    const cancelledSessionId = sessionId ?? agentHost.getSession()?.sessionId;
    try {
      await awaitExtensionsBound(deps);
      await agentHost.abort({ traceId, sessionId });
      if (cancelledSessionId) completeBackgroundSession(cancelledSessionId, "stopped", "Cancelled by user.");
      hostDispatched("agent:abort", traceId, sessionId);
      return { ok: true };
    } catch (err) {
      hostFailed("agent:abort", traceId, err);
      throw err;
    }
  });
  ipcMain.handle("agent:set-model", async (_e, input: string | { sessionId?: string; modelId: string; traceId?: string }) => {
    await ensureAgentHost();
    const payload = typeof input === "string" ? undefined : recordValue(input, "agent:set-model payload");
    const sessionId = payload?.sessionId === undefined ? undefined : requiredString(payload.sessionId, "sessionId");
    if (sessionId !== undefined && !agentHost.getSession(sessionId)) throw new Error(`Pi session is not loaded: ${sessionId}`);
    const modelId = requiredString(typeof input === "string" ? input : payload?.modelId, "modelId");
    const traceId = optionalString((typeof input === "string" ? undefined : payload?.traceId), "traceId") ?? generateTraceId();
    hostReceived("agent:set-model", traceId, sessionId);
    try {
      await awaitExtensionsBound(deps);
      await assertPolicyModelAllowed(modelId);
      await enforceEnterpriseModelPolicy(modelId);
      await agentHost.setModel(modelId, { traceId, sessionId });
      hostDispatched("agent:set-model", traceId, sessionId);
      return { ok: true, model: agentHost.getModel() };
    } catch (err) {
      hostFailed("agent:set-model", traceId, err);
      throw err;
    }
  });

  ipcMain.handle("agent:compact", async (_e, input?: { sessionId?: string; customInstructions?: string; traceId?: string }) => {
    await ensureAgentHost();
    const payload = input === undefined ? {} : recordValue(input, "agent:compact payload");
    const sessionId = payload.sessionId === undefined ? undefined : requiredString(payload.sessionId, "sessionId");
    if (sessionId !== undefined && !agentHost.getSession(sessionId)) throw new Error(`Pi session is not loaded: ${sessionId}`);
    const traceId = optionalString(payload.traceId, "traceId") ?? generateTraceId();
    hostReceived("agent:compact", traceId, sessionId);
    try {
      await awaitExtensionsBound(deps);
      const customInstructions = payload.customInstructions === undefined ? undefined : optionalString(payload.customInstructions, "customInstructions");
      const result = await agentHost.compact(customInstructions, sessionId);
      hostDispatched("agent:compact", traceId, sessionId);
      return { ok: true, result };
    } catch (err) {
      hostFailed("agent:compact", traceId, err);
      throw err;
    }
  });
  ipcMain.handle("agent:set-auto-compaction", async (_e, input: { sessionId?: string; enabled: boolean; traceId?: string }) => {
    await ensureAgentHost();
    const payload = recordValue(input, "agent:set-auto-compaction payload");
    const sessionId = payload.sessionId === undefined ? undefined : requiredString(payload.sessionId, "sessionId");
    if (sessionId !== undefined && !agentHost.getSession(sessionId)) throw new Error(`Pi session is not loaded: ${sessionId}`);
    const traceId = optionalString(payload.traceId, "traceId") ?? generateTraceId();
    hostReceived("agent:set-auto-compaction", traceId, sessionId);
    try {
      agentHost.setAutoCompaction(requiredBoolean(payload.enabled, "enabled"), sessionId);
      hostDispatched("agent:set-auto-compaction", traceId, sessionId);
      return { ok: true, enabled: requiredBoolean(payload.enabled, "enabled") };
    } catch (err) {
      hostFailed("agent:set-auto-compaction", traceId, err);
      throw err;
    }
  });
  ipcMain.handle("agent:set-auto-retry", async (_e, input: { sessionId?: string; enabled: boolean; traceId?: string }) => {
    await ensureAgentHost();
    const payload = recordValue(input, "agent:set-auto-retry payload");
    const sessionId = payload.sessionId === undefined ? undefined : requiredString(payload.sessionId, "sessionId");
    if (sessionId !== undefined && !agentHost.getSession(sessionId)) throw new Error(`Pi session is not loaded: ${sessionId}`);
    const traceId = optionalString(payload.traceId, "traceId") ?? generateTraceId();
    hostReceived("agent:set-auto-retry", traceId, sessionId);
    try {
      agentHost.setAutoRetry(requiredBoolean(payload.enabled, "enabled"), sessionId);
      hostDispatched("agent:set-auto-retry", traceId, sessionId);
      return { ok: true, enabled: requiredBoolean(payload.enabled, "enabled") };
    } catch (err) {
      hostFailed("agent:set-auto-retry", traceId, err);
      throw err;
    }
  });
  ipcMain.handle("agent:abort-retry", async (_e, input?: { sessionId?: string; traceId?: string }) => {
    await ensureAgentHost();
    const payload = input === undefined ? {} : recordValue(input, "agent:abort-retry payload");
    const sessionId = payload.sessionId === undefined ? undefined : requiredString(payload.sessionId, "sessionId");
    if (sessionId !== undefined && !agentHost.getSession(sessionId)) throw new Error(`Pi session is not loaded: ${sessionId}`);
    const traceId = optionalString(payload.traceId, "traceId") ?? generateTraceId();
    hostReceived("agent:abort-retry", traceId, sessionId);
    try {
      agentHost.abortRetry(sessionId);
      hostDispatched("agent:abort-retry", traceId, sessionId);
      return { ok: true };
    } catch (err) {
      hostFailed("agent:abort-retry", traceId, err);
      throw err;
    }
  });
  ipcMain.handle("agent:abort-bash", async (_e, input?: { sessionId?: string; traceId?: string }) => {
    await ensureAgentHost();
    const payload = input === undefined ? {} : recordValue(input, "agent:abort-bash payload");
    const sessionId = payload.sessionId === undefined ? undefined : requiredString(payload.sessionId, "sessionId");
    if (sessionId !== undefined && !agentHost.getSession(sessionId)) throw new Error(`Pi session is not loaded: ${sessionId}`);
    const traceId = optionalString(payload.traceId, "traceId") ?? generateTraceId();
    hostReceived("agent:abort-bash", traceId, sessionId);
    try {
      agentHost.abortBash(sessionId);
      hostDispatched("agent:abort-bash", traceId, sessionId);
      return { ok: true };
    } catch (err) {
      hostFailed("agent:abort-bash", traceId, err);
      throw err;
    }
  });
  ipcMain.handle("agent:set-steering-mode", async (_e, input: { sessionId?: string; mode: "all" | "one-at-a-time"; traceId?: string }) => {
    await ensureAgentHost();
    const payload = recordValue(input, "agent:set-steering-mode payload");
    const sessionId = payload.sessionId === undefined ? undefined : requiredString(payload.sessionId, "sessionId");
    if (sessionId !== undefined && !agentHost.getSession(sessionId)) throw new Error(`Pi session is not loaded: ${sessionId}`);
    const traceId = optionalString(payload.traceId, "traceId") ?? generateTraceId();
    hostReceived("agent:set-steering-mode", traceId, sessionId);
    try {
      await agentHost.setSteeringMode(stringValue(payload.mode, "mode") as "all" | "one-at-a-time", sessionId);
      hostDispatched("agent:set-steering-mode", traceId, sessionId);
      return { ok: true, mode: payload.mode };
    } catch (err) {
      hostFailed("agent:set-steering-mode", traceId, err);
      throw err;
    }
  });
  ipcMain.handle("agent:set-follow-up-mode", async (_e, input: { sessionId?: string; mode: "all" | "one-at-a-time"; traceId?: string }) => {
    await ensureAgentHost();
    const payload = recordValue(input, "agent:set-follow-up-mode payload");
    const sessionId = payload.sessionId === undefined ? undefined : requiredString(payload.sessionId, "sessionId");
    if (sessionId !== undefined && !agentHost.getSession(sessionId)) throw new Error(`Pi session is not loaded: ${sessionId}`);
    const traceId = optionalString(payload.traceId, "traceId") ?? generateTraceId();
    hostReceived("agent:set-follow-up-mode", traceId, sessionId);
    try {
      await agentHost.setFollowUpMode(stringValue(payload.mode, "mode") as "all" | "one-at-a-time", sessionId);
      hostDispatched("agent:set-follow-up-mode", traceId, sessionId);
      return { ok: true, mode: payload.mode };
    } catch (err) {
      hostFailed("agent:set-follow-up-mode", traceId, err);
      throw err;
    }
  });
  ipcMain.handle("agent:fork-session", async (_e, input: { sessionId?: string; entryId: string; traceId?: string }) => {
    await ensureAgentHost();
    const payload = recordValue(input, "agent:fork-session payload");
    const sessionId = payload.sessionId === undefined ? undefined : requiredString(payload.sessionId, "sessionId");
    if (sessionId !== undefined && !agentHost.getSession(sessionId)) throw new Error(`Pi session is not loaded: ${sessionId}`);
    const traceId = optionalString(payload.traceId, "traceId") ?? generateTraceId();
    const entryId = requiredString(payload.entryId, "entryId");
    hostReceived("agent:fork-session", traceId, sessionId);
    try {
      const result = await agentHost.forkSession(entryId, sessionId);
      hostDispatched("agent:fork-session", traceId, sessionId);
      return result;
    } catch (err) {
      hostFailed("agent:fork-session", traceId, err);
      throw err;
    }
  });

  ipcMain.handle("agent:prompt-content", async (_e, input: {
    sessionId?: string;
    content: Array<
      | { type: "text"; text: string }
      | { type: "image"; mediaType: string; data: string; name?: string }
      | { type: "file"; mediaType: string; data: string; name?: string }
    >;
    mode?: "queue" | "steer";
    traceId?: string;
    autoMode?: boolean;
  }) => {
    const payload = recordValue(input, "agent:prompt-content payload");
    const sessionId = payload.sessionId === undefined ? undefined : requiredString(payload.sessionId, "sessionId");
    if (sessionId !== undefined && !agentHost.getSession(sessionId)) throw new Error(`Pi session is not loaded: ${sessionId}`);
    const traceId = optionalString(payload.traceId, "traceId") ?? generateTraceId();
    const autoMode = payload.autoMode === undefined ? false : requiredBoolean(payload.autoMode, "autoMode");
    const content = promptContent(payload.content, "content");
    void captureMediaParts(content, "upload", sessionId);
    hostReceived("agent:prompt-content", traceId, sessionId);
    try {

      const ctx = agentHost.getContext() as { get?: (k: string) => { promptContent?: (parts: readonly unknown[], mode?: "queue" | "steer", opts?: { sessionId?: string; signal?: AbortSignal }) => Promise<{ itemId?: string }> } | undefined } | undefined;
      const ninsorAgentSession = ctx?.get?.("ninsorAgentSession");
      if (!ninsorAgentSession?.promptContent) throw new Error("Pi session prompt is unavailable");
      await awaitExtensionsBound(deps);
      if (autoMode) {
        const promptText = content
          .filter((part) => part.type === "text")
          .map((part) => part.text)
          .join("\n");
        const requiresImages = content.some((part) => part.type === "image");
        await applyAutoModel(deps, promptText, requiresImages, traceId, sessionId);
      }
      const key = resolveAbortKey(agentHost, sessionId, traceId);
      const { controller, release } = beginInflightAbort(key);
      let result: { itemId?: string } | undefined;
      try {
        result = await ninsorAgentSession.promptContent(content, payload.mode === "steer" ? "steer" : "queue", { sessionId, signal: controller.signal });
      } finally {
        release();
      }
      hostDispatched("agent:prompt-content", traceId, sessionId);
      return { ok: true, itemId: result?.itemId };
    } catch (err) {
      hostFailed("agent:prompt-content", traceId, err);
      throw err;
    }
  });

  ipcMain.handle("agent:set-thinking-level", async (_e, input: { sessionId?: string; level: "off" | "minimal" | "low" | "medium" | "high" | "xhigh"; traceId?: string }) => {
    const payload = recordValue(input, "agent:set-thinking-level payload");
    const sessionId = payload.sessionId === undefined ? undefined : requiredString(payload.sessionId, "sessionId");
    if (sessionId !== undefined && !agentHost.getSession(sessionId)) throw new Error(`Pi session is not loaded: ${sessionId}`);
    const traceId = optionalString(payload.traceId, "traceId") ?? generateTraceId();
    const level = thinkingLevel(payload.level, "level");
    hostReceived("agent:set-thinking-level", traceId, sessionId);
    try {
      const ctx = agentHost.getContext() as { get?: (k: string) => { setThinkingLevel?: (l: "off" | "minimal" | "low" | "medium" | "high" | "xhigh", sessionId?: string) => Promise<"off" | "minimal" | "low" | "medium" | "high" | "xhigh"> } | undefined } | undefined;
      const ninsorAgentSession = ctx?.get?.("ninsorAgentSession");
      if (!ninsorAgentSession?.setThinkingLevel) throw new Error("Pi session setThinkingLevel is unavailable");

      const applied = await ninsorAgentSession.setThinkingLevel(level, sessionId);
      hostDispatched("agent:set-thinking-level", traceId, sessionId);
      return { ok: true, level: applied };
    } catch (err) {
      hostFailed("agent:set-thinking-level", traceId, err);
      throw err;
    }
  });

  ipcMain.handle("agent:set-permission-mode", async (_e, input: { sessionId?: string; mode: "agent" | "plan" | "debug" | "ask"; traceId?: string }) => {
    const payload = recordValue(input, "agent:set-permission-mode payload");
    const sessionId = payload.sessionId === undefined ? undefined : requiredString(payload.sessionId, "sessionId");
    if (sessionId !== undefined && !agentHost.getSession(sessionId)) throw new Error(`Pi session is not loaded: ${sessionId}`);
    const traceId = optionalString(payload.traceId, "traceId") ?? generateTraceId();
    const mode = publicPermissionMode(payload.mode, "mode");
    hostReceived("agent:set-permission-mode", traceId, sessionId);
    try {
      const handlers = (await import("../../../../platform/agent/node/permissions/agentPermissionBridge")).agentPermissionBridge;
       
      handlers.writeMode(mode as never);
      hostDispatched("agent:set-permission-mode", traceId, sessionId);
      return { ok: true, mode };
    } catch (err) {
      hostFailed("agent:set-permission-mode", traceId, err);
      throw err;
    }
  });

  ipcMain.handle("agent:approve-plan", async (_e, input: { sessionId?: string; planId?: string; traceId?: string }) => {
    await ensureAgentHost();
    const payload = recordValue(input, "agent:approve-plan payload");
    const sessionId = payload.sessionId === undefined ? undefined : requiredString(payload.sessionId, "sessionId");
    if (sessionId !== undefined && !agentHost.getSession(sessionId)) throw new Error(`Pi session is not loaded: ${sessionId}`);
    const traceId = optionalString(payload.traceId, "traceId") ?? generateTraceId();
    hostReceived("agent:approve-plan", traceId, sessionId);
    if (typeof (agentHost as { brainInvoke?: unknown }).brainInvoke === "function") {
      const sid = sessionId ?? agentHost.getSession()?.sessionId ?? "default";
      try {
        const { agentPermissionBridge } = await import("../../../../platform/agent/node/permissions/agentPermissionBridge");
        const { emitRendererEvent } = await import("./agentHostProxy");
        agentPermissionBridge.writeMode("agent" as never);
        emitRendererEvent("pi://plan-mode", { sessionId, enabled: false });
        await (agentHost as unknown as { brainInvoke: (m: string, a?: unknown[]) => Promise<unknown> }).brainInvoke(
          "approvePlanTransition",
          [{ sessionId: sid }],
        );
        await awaitExtensionsBound(deps);
        const key = resolveAbortKey(agentHost, sessionId, traceId);
        const { controller, release } = beginInflightAbort(key);
        try {
          await agentHost.prompt(
            "Plan approved. Switch to execution and implement the approved plan step by step, verifying all changes before completing.",
            { traceId, sessionId, signal: controller.signal },
          );
        } finally {
          release();
        }
        hostDispatched("agent:approve-plan", traceId, sessionId);
        return { ok: true };
      } catch (err) {
        hostFailed("agent:approve-plan", traceId, err);
        throw err;
      }
    }
    try {
      const { agentPermissionBridge } = await import("../../../../platform/agent/node/permissions/agentPermissionBridge");
      const { emitRendererEvent } = await import("./agentHostProxy");
      const { getBrainController } = await import("../../../../platform/agent/node/brain");
      agentPermissionBridge.writeMode("agent" as never);
      emitRendererEvent("pi://plan-mode", { sessionId, enabled: false });
      const brain = getBrainController();
      if (brain) {
        const sid = sessionId ?? agentHost.getSession()?.sessionId ?? "default";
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
      }
      await awaitExtensionsBound(deps);
      const key = resolveAbortKey(agentHost, sessionId, traceId);
      const { controller, release } = beginInflightAbort(key);
      try {
        await agentHost.prompt(
          "Plan approved. Switch to execution and implement the approved plan step by step, verifying all changes before completing.",
          { traceId, sessionId, signal: controller.signal },
        );
      } finally {
        release();
      }
      hostDispatched("agent:approve-plan", traceId, sessionId);
      return { ok: true };
    } catch (err) {
      hostFailed("agent:approve-plan", traceId, err);
      throw err;
    }
  });

  ipcMain.handle("agent:revise-plan", async (_e, input: { sessionId?: string; planId?: string; feedback: string; traceId?: string }) => {
    await ensureAgentHost();
    const payload = recordValue(input, "agent:revise-plan payload");
    const sessionId = payload.sessionId === undefined ? undefined : requiredString(payload.sessionId, "sessionId");
    if (sessionId !== undefined && !agentHost.getSession(sessionId)) throw new Error(`Pi session is not loaded: ${sessionId}`);
    const feedback = requiredString(payload.feedback, "feedback");
    const traceId = optionalString(payload.traceId, "traceId") ?? generateTraceId();
    hostReceived("agent:revise-plan", traceId, sessionId);
    if (typeof (agentHost as { brainInvoke?: unknown }).brainInvoke === "function") {
      const sid = sessionId ?? agentHost.getSession()?.sessionId ?? "default";
      try {
        await (agentHost as unknown as { brainInvoke: (m: string, a?: unknown[]) => Promise<unknown> }).brainInvoke(
          "revisePlanTransition",
          [{ sessionId: sid, feedback }],
        );
        await awaitExtensionsBound(deps);
        const key = resolveAbortKey(agentHost, sessionId, traceId);
        const { controller, release } = beginInflightAbort(key);
        try {
          await agentHost.prompt(
            `Please revise the implementation plan based on the user's feedback and save the updated plan with \`planSet\` or \`submitPlan\`:\n\n${feedback}`,
            { traceId, sessionId, signal: controller.signal },
          );
        } finally {
          release();
        }
        hostDispatched("agent:revise-plan", traceId, sessionId);
        return { ok: true };
      } catch (err) {
        hostFailed("agent:revise-plan", traceId, err);
        throw err;
      }
    }
    try {
      const { getBrainController } = await import("../../../../platform/agent/node/brain");
      const brain = getBrainController();
      if (brain) {
        const sid = sessionId ?? agentHost.getSession()?.sessionId ?? "default";
        await brain.planWorkflow.resumeLatestForThread(sid, { decision: "revise", feedback }).catch(() => null);
      }
      await awaitExtensionsBound(deps);
      const key = resolveAbortKey(agentHost, sessionId, traceId);
      const { controller, release } = beginInflightAbort(key);
      try {
        await agentHost.prompt(
          `Please revise the implementation plan based on the user's feedback and save the updated plan with \`planSet\` or \`submitPlan\`:\n\n${feedback}`,
          { traceId, sessionId, signal: controller.signal },
        );
      } finally {
        release();
      }
      hostDispatched("agent:revise-plan", traceId, sessionId);
      return { ok: true };
    } catch (err) {
      hostFailed("agent:revise-plan", traceId, err);
      throw err;
    }
  });

  ipcMain.handle("agent:reject-plan", async (_e, input: { sessionId?: string; planId?: string; traceId?: string }) => {
    const payload = recordValue(input, "agent:reject-plan payload");
    const sessionId = payload.sessionId === undefined ? undefined : requiredString(payload.sessionId, "sessionId");
    const traceId = optionalString(payload.traceId, "traceId") ?? generateTraceId();
    hostReceived("agent:reject-plan", traceId, sessionId);
    if (typeof (agentHost as { brainInvoke?: unknown }).brainInvoke === "function") {
      const sid = sessionId ?? agentHost.getSession()?.sessionId ?? "default";
      await (agentHost as unknown as { brainInvoke: (m: string, a?: unknown[]) => Promise<unknown> }).brainInvoke(
        "rejectPlanTransition",
        [{ sessionId: sid }],
      );
      hostDispatched("agent:reject-plan", traceId, sessionId);
      return { ok: true };
    }
    const { getBrainController } = await import("../../../../platform/agent/node/brain");
    const brain = getBrainController();
    if (brain) {
      const sid = sessionId ?? agentHost.getSession()?.sessionId ?? "default";
      await brain.planWorkflow.resumeLatestForThread(sid, { decision: "rejected" }).catch(() => null);
    }
    hostDispatched("agent:reject-plan", traceId, sessionId);
    return { ok: true };
  });
}
