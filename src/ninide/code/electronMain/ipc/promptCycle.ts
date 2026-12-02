/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain } from "electron";

import { generateTraceId } from "@ninide/logging-shared";

import {
  hostDispatched,
  hostFailed,
  hostReceived,
} from "../host/agentHostLog";
import { routeAutoModel } from "../host/agentModelRoutingBridge";
import { getRustAgentBridge } from "../hostAgent";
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
} from "./validation";
import type { AgentHostIpcDeps } from "./agentHostDeps";

const inflightAbortControllers = new Map<string, AbortController>();

const awaitExtensionsBound = async (deps: AgentHostIpcDeps): Promise<void> => {
  await deps.agentHost.extensionsBound()?.catch(() => undefined);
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
  const contextTokens = agentHost.getSession()
    ? agentHost.getSessionStats().inputTokens ?? 0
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
    throw new Error("Rust model router returned a model outside the configured catalog");
  }

  const modelId = `${route.providerId}/${route.modelId}`;
  await assertPolicyModelAllowed(modelId);
  if (current?.provider !== route.providerId || current.id !== route.modelId) {
    await agentHost.setModel(modelId, { traceId, sessionId });
  }
}

export function registerPromptCycleIpc(deps: AgentHostIpcDeps): void {
  const { agentHost, ensureAgentHost } = deps;

  ipcMain.handle("agent:prompt", async (_e, input: string | { sessionId?: string; text: string; traceId?: string; autoMode?: boolean }) => {
    await ensureAgentHost();
    const payload = typeof input === "string" ? undefined : recordValue(input, "agent:prompt payload");
    const sessionId = payload?.sessionId === undefined ? undefined : requiredString(payload.sessionId, "sessionId");
    const activeSessionId = agentHost.getSession()?.sessionId;
    if (sessionId !== undefined && sessionId !== activeSessionId) throw new Error(`Pi session is not loaded: ${sessionId}`);
    const text = requiredString(typeof input === "string" ? input : payload?.text, "prompt");
    const autoMode = payload?.autoMode === undefined ? false : requiredBoolean(payload.autoMode, "autoMode");
    const traceId = optionalString((typeof input === "string" ? undefined : payload?.traceId), "traceId") ?? generateTraceId();
    hostReceived("agent:prompt", traceId, sessionId);

    const key = activeSessionId ?? traceId;
    inflightAbortControllers.get(key)?.abort();
    const controller = new AbortController();
    inflightAbortControllers.set(key, controller);
    try {
      const rustBridge = process.env.NINIDE_USE_RUST_AGENT === "1" ? getRustAgentBridge() : null;
      if (rustBridge) {
        const wsRoot = (agentHost.getSession() as { cwd?: string } | undefined)?.cwd ?? process.cwd();
        await rustBridge.prompt({
          sessionId: activeSessionId ?? key,
          workspaceRoot: wsRoot,
          prompt: text,
        });
        hostDispatched("agent:prompt", traceId, sessionId);
        return { ok: true, engine: "rust" };
      }
      await awaitExtensionsBound(deps);
      if (autoMode) await applyAutoModel(deps, text, false, traceId, sessionId);
      await agentHost.prompt(text, { traceId, sessionId, signal: controller.signal });
      hostDispatched("agent:prompt", traceId, sessionId);
      return { ok: true };
    } catch (err) {
      hostFailed("agent:prompt", traceId, err);
      throw err;
    } finally {
      if (inflightAbortControllers.get(key) === controller) inflightAbortControllers.delete(key);
    }
  });
  ipcMain.handle("agent:steer", async (_e, input: { sessionId?: string; text: string; traceId?: string }) => {
    await ensureAgentHost();
    const payload = recordValue(input, "agent:steer payload");
    const sessionId = payload.sessionId === undefined ? undefined : requiredString(payload.sessionId, "sessionId");
    if (sessionId !== undefined && sessionId !== agentHost.getSession()?.sessionId) throw new Error(`Pi session is not loaded: ${sessionId}`);
    const traceId = optionalString(payload.traceId, "traceId") ?? generateTraceId();
    hostReceived("agent:steer", traceId, sessionId);
    const key = sessionId ?? traceId;
    inflightAbortControllers.get(key)?.abort();
    const controller = new AbortController();
    inflightAbortControllers.set(key, controller);
    try {
      await awaitExtensionsBound(deps);
      await agentHost.steer(requiredString(payload.text, "text"), { traceId, sessionId, signal: controller.signal });
      hostDispatched("agent:steer", traceId, sessionId);
      return { ok: true };
    } catch (err) {
      hostFailed("agent:steer", traceId, err);
      throw err;
    } finally {
      if (inflightAbortControllers.get(key) === controller) inflightAbortControllers.delete(key);
    }
  });
  ipcMain.handle("agent:follow-up", async (_e, input: { sessionId?: string; text: string; traceId?: string }) => {
    await ensureAgentHost();
    const payload = recordValue(input, "agent:follow-up payload");
    const sessionId = payload.sessionId === undefined ? undefined : requiredString(payload.sessionId, "sessionId");
    if (sessionId !== undefined && sessionId !== agentHost.getSession()?.sessionId) throw new Error(`Pi session is not loaded: ${sessionId}`);
    const traceId = optionalString(payload.traceId, "traceId") ?? generateTraceId();
    hostReceived("agent:follow-up", traceId, sessionId);
    const key = sessionId ?? traceId;
    inflightAbortControllers.get(key)?.abort();
    const controller = new AbortController();
    inflightAbortControllers.set(key, controller);
    try {
      await awaitExtensionsBound(deps);
      await agentHost.followUp(requiredString(payload.text, "text"), { traceId, sessionId, signal: controller.signal });
      hostDispatched("agent:follow-up", traceId, sessionId);
      return { ok: true };
    } catch (err) {
      hostFailed("agent:follow-up", traceId, err);
      throw err;
    } finally {
      if (inflightAbortControllers.get(key) === controller) inflightAbortControllers.delete(key);
    }
  });
  ipcMain.handle("agent:abort", async (_e, input?: { sessionId?: string; traceId?: string }) => {
    await ensureAgentHost();
    let sessionId: string | undefined;
    const traceId = optionalString(input?.traceId, "traceId") ?? generateTraceId();
    if (input !== undefined) {
      const payload = recordValue(input, "agent:abort payload");
      sessionId = payload.sessionId === undefined ? undefined : requiredString(payload.sessionId, "sessionId");
      if (sessionId !== undefined && sessionId !== agentHost.getSession()?.sessionId) throw new Error(`Pi session is not loaded: ${sessionId}`);
    }
    hostReceived("agent:abort", traceId, sessionId);

    const key = sessionId ?? agentHost.getSession()?.sessionId ?? traceId;
    const inflight = inflightAbortControllers.get(key);
    inflight?.abort();
    if (inflight) inflightAbortControllers.delete(key);
    try {
      const rustBridge = process.env.NINIDE_USE_RUST_AGENT === "1" ? getRustAgentBridge() : null;
      if (rustBridge) {
        await rustBridge.abort(key);
        hostDispatched("agent:abort", traceId, sessionId);
        return { ok: true, engine: "rust" };
      }
      await awaitExtensionsBound(deps);
      await agentHost.abort({ traceId, sessionId });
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
    if (sessionId !== undefined && sessionId !== agentHost.getSession()?.sessionId) throw new Error(`Pi session is not loaded: ${sessionId}`);
    const modelId = requiredString(typeof input === "string" ? input : payload?.modelId, "modelId");
    const traceId = optionalString((typeof input === "string" ? undefined : payload?.traceId), "traceId") ?? generateTraceId();
    hostReceived("agent:set-model", traceId, sessionId);
    try {
      await awaitExtensionsBound(deps);
      await assertPolicyModelAllowed(modelId);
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
    if (sessionId !== undefined && sessionId !== agentHost.getSession()?.sessionId) throw new Error(`Pi session is not loaded: ${sessionId}`);
    const traceId = optionalString(payload.traceId, "traceId") ?? generateTraceId();
    hostReceived("agent:compact", traceId, sessionId);
    try {
      await awaitExtensionsBound(deps);
      const customInstructions = payload.customInstructions === undefined ? undefined : optionalString(payload.customInstructions, "customInstructions");
      const result = await agentHost.compact(customInstructions);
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
    if (sessionId !== undefined && sessionId !== agentHost.getSession()?.sessionId) throw new Error(`Pi session is not loaded: ${sessionId}`);
    const traceId = optionalString(payload.traceId, "traceId") ?? generateTraceId();
    hostReceived("agent:set-auto-compaction", traceId, sessionId);
    try {
      agentHost.setAutoCompaction(requiredBoolean(payload.enabled, "enabled"));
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
    if (sessionId !== undefined && sessionId !== agentHost.getSession()?.sessionId) throw new Error(`Pi session is not loaded: ${sessionId}`);
    const traceId = optionalString(payload.traceId, "traceId") ?? generateTraceId();
    hostReceived("agent:set-auto-retry", traceId, sessionId);
    try {
      agentHost.setAutoRetry(requiredBoolean(payload.enabled, "enabled"));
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
    if (sessionId !== undefined && sessionId !== agentHost.getSession()?.sessionId) throw new Error(`Pi session is not loaded: ${sessionId}`);
    const traceId = optionalString(payload.traceId, "traceId") ?? generateTraceId();
    hostReceived("agent:abort-retry", traceId, sessionId);
    try {
      agentHost.abortRetry();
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
    if (sessionId !== undefined && sessionId !== agentHost.getSession()?.sessionId) throw new Error(`Pi session is not loaded: ${sessionId}`);
    const traceId = optionalString(payload.traceId, "traceId") ?? generateTraceId();
    hostReceived("agent:abort-bash", traceId, sessionId);
    try {
      agentHost.abortBash();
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
    if (sessionId !== undefined && sessionId !== agentHost.getSession()?.sessionId) throw new Error(`Pi session is not loaded: ${sessionId}`);
    const traceId = optionalString(payload.traceId, "traceId") ?? generateTraceId();
    hostReceived("agent:set-steering-mode", traceId, sessionId);
    try {
      agentHost.setSteeringMode(stringValue(payload.mode, "mode") as "all" | "one-at-a-time");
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
    if (sessionId !== undefined && sessionId !== agentHost.getSession()?.sessionId) throw new Error(`Pi session is not loaded: ${sessionId}`);
    const traceId = optionalString(payload.traceId, "traceId") ?? generateTraceId();
    hostReceived("agent:set-follow-up-mode", traceId, sessionId);
    try {
      agentHost.setFollowUpMode(stringValue(payload.mode, "mode") as "all" | "one-at-a-time");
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
    if (sessionId !== undefined && sessionId !== agentHost.getSession()?.sessionId) throw new Error(`Pi session is not loaded: ${sessionId}`);
    const traceId = optionalString(payload.traceId, "traceId") ?? generateTraceId();
    const entryId = requiredString(payload.entryId, "entryId");
    hostReceived("agent:fork-session", traceId, sessionId);
    try {
      const result = await agentHost.forkSession(entryId);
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
    if (sessionId !== undefined && sessionId !== agentHost.getSession()?.sessionId) throw new Error(`Pi session is not loaded: ${sessionId}`);
    const traceId = optionalString(payload.traceId, "traceId") ?? generateTraceId();
    const autoMode = payload.autoMode === undefined ? false : requiredBoolean(payload.autoMode, "autoMode");
    const content = promptContent(payload.content, "content");
    hostReceived("agent:prompt-content", traceId, sessionId);
    try {

      const ctx = agentHost.getContext() as { get?: (k: string) => { promptContent?: (parts: readonly unknown[], mode?: "queue" | "steer") => Promise<{ itemId?: string }> } | undefined } | undefined;
      const piSession = ctx?.get?.("piSession");
      if (!piSession?.promptContent) throw new Error("Pi session prompt is unavailable");
      await awaitExtensionsBound(deps);
      if (autoMode) {
        const promptText = content
          .filter((part) => part.type === "text")
          .map((part) => part.text)
          .join("\n");
        const requiresImages = content.some((part) => part.type === "image");
        await applyAutoModel(deps, promptText, requiresImages, traceId, sessionId);
      }
      const result = await piSession.promptContent(content, payload.mode === "steer" ? "steer" : "queue");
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
    if (sessionId !== undefined && sessionId !== agentHost.getSession()?.sessionId) throw new Error(`Pi session is not loaded: ${sessionId}`);
    const traceId = optionalString(payload.traceId, "traceId") ?? generateTraceId();
    const level = thinkingLevel(payload.level, "level");
    hostReceived("agent:set-thinking-level", traceId, sessionId);
    try {
      const ctx = agentHost.getContext() as { get?: (k: string) => { setThinkingLevel?: (l: "off" | "minimal" | "low" | "medium" | "high" | "xhigh") => Promise<"off" | "minimal" | "low" | "medium" | "high" | "xhigh"> } | undefined } | undefined;
      const piSession = ctx?.get?.("piSession");
      if (!piSession?.setThinkingLevel) throw new Error("Pi session setThinkingLevel is unavailable");

      const applied = await piSession.setThinkingLevel(level);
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
    if (sessionId !== undefined && sessionId !== agentHost.getSession()?.sessionId) throw new Error(`Pi session is not loaded: ${sessionId}`);
    const traceId = optionalString(payload.traceId, "traceId") ?? generateTraceId();
    const mode = publicPermissionMode(payload.mode, "mode");
    hostReceived("agent:set-permission-mode", traceId, sessionId);
    try {
      const handlers = (await import("../host/agentPermissionBridge")).agentPermissionBridge;
       
      handlers.writeMode(mode as never);
      hostDispatched("agent:set-permission-mode", traceId, sessionId);
      return { ok: true, mode };
    } catch (err) {
      hostFailed("agent:set-permission-mode", traceId, err);
      throw err;
    }
  });
}
