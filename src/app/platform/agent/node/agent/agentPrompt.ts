/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  ModelRuntime,
  ModelRegistry,
  type AgentSession,
  type AgentSessionEvent,
} from "@earendil-works/pi-coding-agent";

import type { SessionEventRecord } from "../sessions/sessionEventLog";
import type { StoredSessionAttachment } from "../sessions/sessionAttachments";

import type { NinsorAgentPromptContentPart } from "./stateShape";
import type { AppThinkingLevel } from "../../common/validation";
import { generateTraceId } from "@app/loggingShared";
import {
  hostReceived as hostReceivedLog,
  hostDispatched as hostDispatchedLog,
  hostFailed as hostFailedLog,
} from "./agentLog";
import { getAgentHostDeps } from "../../common/contracts/hostDeps";
import { writePromptHistory } from "../extensions/extensionResources";
import { type AgentHostState } from "./stateShape";
import { createDefaultAgentHostState } from "./defaultState";
import {
  beginEnterpriseTurn,
  enforceEnterprisePromptPolicy,
  finishEnterpriseTurn,
  formatQualifiedModelId,
  readSessionTokenTotals,
  type EnterpriseTurnReservation,
} from "./billingPolicy";
import { cancelPendingUiRequestsForSession } from "./uiRequestResolver";
import { DEFAULT_TRUNCATION_OPTIONS } from "../context/documents/documentTruncator";
import { extractDocumentPromptBlocks, persistAndMapPublicContent } from "./promptContentPrep";
import { getSessionRunCoordinator } from "../brain/controller/doorbellCoordinator";
import {
  beginPromptRecovery,
  endPromptRecovery,
  finalizeTurnCompletionIfNeeded,
} from "./pendingContinuation";
import { clearActiveRetryStatus, clearTurnErrorEmitted, consumeTurnErrorEmitted } from "./retryStatus";
import { classifyPromptFailure, runWithSelfHealing } from "../providers/failoverPolicy";
import { createSelfHealingHooks } from "./selfHealingHooks";
import { assertModelAllowedByLocalLock } from "../providers/modelRouting";
import { getAgentRuntimeConfig } from "./agentRuntimeConfig";
import { scrubSecretsFromText } from "../tools/guard/security/secretScrubber";
import { beginTrace, getActiveTrace } from "../brain/observability/trace";

let state: AgentHostState = createDefaultAgentHostState();

let eventHandlers: Set<EventHandler> = new Set();
let pluginEventHandlers: Set<PluginEventHandler> = new Set();

let emitPluginEvent: (type: string, payload: unknown) => void = () => undefined;
let emitRendererEvent: (channel: string, payload: unknown) => void = () => undefined;
let publicQueueItems: (session: unknown) => readonly unknown[] = () => [];

export function installAgentPrompt(deps: {
  state: AgentHostState;
  emitPluginEvent: (type: string, payload: unknown) => void;
  emitRendererEvent: (channel: string, payload: unknown) => void;
  publicQueueItems: (session: unknown) => readonly unknown[];
}): void {
  if (deps.state) state = deps.state;

  for (const h of eventHandlers) deps.state.eventHandlers.add(h);
  for (const h of pluginEventHandlers) deps.state.pluginEventHandlers.add(h);
  eventHandlers = deps.state.eventHandlers;
  pluginEventHandlers = deps.state.pluginEventHandlers;
  if (deps.emitPluginEvent) emitPluginEvent = deps.emitPluginEvent;
  if (deps.emitRendererEvent) emitRendererEvent = deps.emitRendererEvent;
  if (deps.publicQueueItems) publicQueueItems = deps.publicQueueItems;
}

type EventHandler = (event: AgentSessionEvent) => void;
type PluginEventHandler = (event: SessionEventRecord & { eventVersion: 1 }) => void;
type PromptResult = { itemId?: string };

function getSession(sessionId?: string): AgentSession | null {
  if (sessionId && state.resolveSession) {
    return state.resolveSession(sessionId) ?? (state.session?.sessionId === sessionId ? state.session : null);
  }
  return state.session;
}

function onEvent(handler: EventHandler): () => void {
  eventHandlers.add(handler);
  return () => eventHandlers.delete(handler);
}

function onPluginEvent(handler: PluginEventHandler): () => void {
  pluginEventHandlers.add(handler);
  return () => pluginEventHandlers.delete(handler);
}

function createAbortError(signal?: AbortSignal): Error {
  if (signal?.reason instanceof Error) return signal.reason;
  const message = typeof signal?.reason === "string" && signal.reason.trim()
    ? signal.reason.trim()
    : "Operation aborted";
  return Object.assign(new Error(message), { name: "AbortError" });
}

const activeAbortPromises = new Map<string, Promise<void>>();

class RecoverableSessionError extends Error {
  readonly alreadyRecordedOnSession = true;
  constructor(message: string) {
    super(message);
    this.name = "RecoverableSessionError";
  }
}

function emitRecoverableTurnFailure(sessionId: string, errorMessage: string): void {
  clearActiveRetryStatus(sessionId, emitRendererEvent);
  if (consumeTurnErrorEmitted(sessionId)) return;
  const kind = /rate.?limit|too many requests|429/i.test(errorMessage) ? "rate_limit" : "error";
  emitPluginEvent("turn/error", {
    sessionId,
    kind,
    detail: errorMessage,
  });
  emitRendererEvent("pi://turn-error", {
    sessionId,
    kind,
    detail: errorMessage,
  });
}

function getTrailingErrorAssistantMessage(
  session: NonNullable<AgentHostState["session"]>,
): { stopReason?: string; errorMessage?: string } | undefined {
  const messages = (session as unknown as { messages?: ReadonlyArray<{ role?: unknown; stopReason?: unknown; errorMessage?: unknown }> }).messages;
  if (!Array.isArray(messages) || messages.length === 0) return undefined;
  const last = messages[messages.length - 1];
  if (!last || last.role !== "assistant" || last.stopReason !== "error") return undefined;
  return {
    stopReason: typeof last.stopReason === "string" ? last.stopReason : undefined,
    errorMessage: typeof last.errorMessage === "string" ? last.errorMessage : undefined,
  };
}

interface PromptRetrySession {
  messages?: ReadonlyArray<Record<string, unknown>>;
  agent?: {
    state?: { messages?: Array<Record<string, unknown>> };
    continue?: () => Promise<void>;
  };
  sessionManager?: {
    getBranch?: () => ReadonlyArray<{ id?: string; type?: string; message?: Record<string, unknown> }>;
    appendContextEdit?: (targetId: string, replacement: null) => string;
    buildSessionProjection?: () => { messages?: Array<Record<string, unknown>> };
  };
}

/**
 * Retries a failed assistant turn without re-sending the user prompt.
 * Uses the official AgentSession/Agent public surface: omit the failed assistant
 * message via a context edit (same mechanism as Pi's internal retry), refresh the
 * live projection, then continue from the clean transcript.
 */
async function runSessionPromptAttempt(
  targetSession: NonNullable<AgentHostState["session"]>,
  isRetryAttempt: boolean,
  initialRun: () => Promise<void>,
): Promise<void> {
  if (isRetryAttempt) {
    const session = targetSession as unknown as PromptRetrySession;
    const agent = session.agent;
    const liveState = agent?.state;
    const liveMessages = liveState?.messages;
    const trailing = liveMessages?.[liveMessages.length - 1];
    const failingAssistant = trailing?.role === "assistant" && trailing?.stopReason === "error" ? trailing : undefined;
    if (liveState && Array.isArray(liveMessages) && failingAssistant && typeof agent?.continue === "function") {
      let resumed = false;
      const manager = session.sessionManager;
      if (manager?.getBranch && manager.appendContextEdit && manager.buildSessionProjection) {
        try {
          const branch = manager.getBranch();
          const failedEntry = [...branch]
            .reverse()
            .find((entry) =>
              entry.type === "message" &&
              entry.message?.role === "assistant" &&
              entry.message?.stopReason === "error",
            );
          if (failedEntry?.id) {
            manager.appendContextEdit(failedEntry.id, null);
            const projection = manager.buildSessionProjection();
            if (Array.isArray(projection.messages)) {
              liveState.messages = projection.messages;
              resumed = true;
            }
          }
        } catch {
          resumed = false;
        }
      }
      if (!resumed) {
        const cleaned = [...liveMessages];
        while (
          cleaned.length > 0 &&
          cleaned[cleaned.length - 1]?.role === "assistant" &&
          cleaned[cleaned.length - 1]?.stopReason === "error"
        ) {
          cleaned.pop();
        }
        if (cleaned.length === liveMessages.length) {
          await initialRun();
          return;
        }
        liveState.messages = cleaned;
      }
      await agent.continue();
      return;
    }
  }
  await initialRun();
}

function throwIfRecoverableAssistantFailure(
  targetSession: NonNullable<AgentHostState["session"]>,
  signal: AbortSignal | undefined,
): void {
  if (signal?.aborted) return;
  const trailingError = getTrailingErrorAssistantMessage(targetSession);
  if (!trailingError?.errorMessage) return;
  const category = classifyPromptFailure(trailingError.errorMessage);
  if (category === "context_overflow" || category === "transient_provider") {
    throw new RecoverableSessionError(trailingError.errorMessage);
  }
}

function selfHealingHooks<T>(
  targetSession: NonNullable<AgentHostState["session"]>,
  signal: AbortSignal | undefined,
  execute: () => Promise<T>,
) {
  return createSelfHealingHooks({
    state,
    targetSession,
    signal,
    emitPluginEvent,
    emitRendererEvent,
    execute,
  });
}

function bindAbortSignal(
  targetSession: Pick<NonNullable<AgentHostState["session"]>, "abort"> & { sessionId?: string },
  signal?: AbortSignal,
): { throwIfAborted: () => void; release: () => void } {
  if (!signal) {
    return { throwIfAborted: () => undefined, release: () => undefined };
  }
  if (signal.aborted) {
    throw createAbortError(signal);
  }
  const sid = targetSession.sessionId;
  const onAbort = (): void => {
    const abortTask = Promise.resolve(targetSession.abort?.()).catch(() => undefined).then(() => undefined);
    if (sid) {
      activeAbortPromises.set(sid, abortTask);
      void abortTask.finally(() => {
        if (activeAbortPromises.get(sid) === abortTask) {
          activeAbortPromises.delete(sid);
        }
      });
    }
  };
  signal.addEventListener("abort", onAbort, { once: true });
  return {
    throwIfAborted: () => {
      if (signal.aborted) throw createAbortError(signal);
    },
    release: () => {
      signal.removeEventListener("abort", onAbort);
    },
  };
}

export async function prompt(
  text: string,
  options?: { traceId?: string; sessionId?: string; signal?: AbortSignal },
): Promise<void> {
  const traceId = options?.traceId ?? generateTraceId();
  const targetSession = getSession(options?.sessionId);
  const sessionId = options?.sessionId ?? targetSession?.sessionId;
  hostReceivedLog("agent:prompt", traceId, sessionId);
  if (!targetSession) {
    const err = new Error("app-agent: session not initialized");
    hostFailedLog("agent:prompt", traceId, err);
    throw err;
  }
  // Register the canonical IPC traceId for this session so every Brain processor,
  // tool and subagent run can be attributed to the originating user request.
  beginTrace(targetSession.sessionId, traceId);
  if (options?.signal?.aborted) {
    const err = createAbortError(options.signal);
    hostFailedLog("agent:prompt", traceId, err);
    throw err;
  }

  return getSessionRunCoordinator().schedule(
    targetSession.sessionId,
    "prompt",
    async (runSignal) => {
      let abortBinding: ReturnType<typeof bindAbortSignal>;
      try {
        abortBinding = bindAbortSignal(targetSession, runSignal);
      } catch (err) {
        hostFailedLog("agent:prompt", traceId, err);
        throw err;
      }

      let reservation: EnterpriseTurnReservation | null = null;
      let turnSucceeded = false;
      let busySet = false;
      let spanId: string | undefined;
      try {
        await state.extensionsBound;
        abortBinding.throwIfAborted();

        const sessionModel = (
          targetSession as unknown as {
            model?: { provider?: string; id?: string; api?: string; baseUrl?: string };
          }
        ).model;
        const fallbackModel = state.model as
          { provider?: string; id?: string; api?: string; baseUrl?: string } | undefined;
        const resolvedModel = sessionModel ?? fallbackModel;
        assertModelAllowedByLocalLock(resolvedModel);
        const runtimeCfg = getAgentRuntimeConfig();
        const safeText = runtimeCfg.secretScrubberEnabled
          ? scrubSecretsFromText(text, runtimeCfg.customSecretPatterns).text
          : text;
        const beforeTokens = readSessionTokenTotals(targetSession);
        reservation = await beginEnterpriseTurn({
          traceId,
          providerId: resolvedModel?.provider,
          modelId: resolvedModel?.id,
          promptText: safeText,
          beforeTokens,
        });
        abortBinding.throwIfAborted();

        console.log("[app] pi prompt.start", {
          traceId,
          sessionId,
          textLength: safeText.length,
          provider: resolvedModel?.provider,
          model: resolvedModel?.id,
          api: resolvedModel?.api,
          baseUrl: resolvedModel?.baseUrl,
        });
        emitPluginEvent("session/input", { sessionId: targetSession.sessionId, text: safeText });
        void writePromptHistory(text).catch(() => undefined);
        abortBinding.throwIfAborted();
        state.setSessionBusy?.(targetSession.sessionId, true);
        busySet = true;
        spanId = getAgentHostDeps().diagnostics?.beginSpan("agent.prompt", { sessionId: targetSession.sessionId }) ?? "";
        clearTurnErrorEmitted(targetSession.sessionId);
        let isRetryAttempt = false;
        beginPromptRecovery(targetSession.sessionId);
        try {
          await runWithSelfHealing(
            selfHealingHooks(targetSession, runSignal, async () => {
              const retry = isRetryAttempt;
              isRetryAttempt = true;
              await runSessionPromptAttempt(targetSession, retry, () => targetSession.prompt(safeText));
              throwIfRecoverableAssistantFailure(targetSession, runSignal);
            }),
          );
        } catch (healingError) {
          if (healingError instanceof RecoverableSessionError) {
            abortBinding.throwIfAborted();
            emitRecoverableTurnFailure(targetSession.sessionId, healingError.message);
            turnSucceeded = false;
            getAgentHostDeps().diagnostics?.endSpan(spanId, { error: healingError, category: "agent" });
            hostFailedLog("agent:prompt", traceId, healingError);
            return;
          }
          throw healingError;
        } finally {
          endPromptRecovery(targetSession.sessionId);
        }
        abortBinding.throwIfAborted();
        turnSucceeded = !getTrailingErrorAssistantMessage(targetSession);
        getAgentHostDeps().diagnostics?.endSpan(spanId, { warnThresholdMs: 15_000, category: "agent" });
        console.log("[app] pi prompt.dispatched", { traceId, sessionId });
        hostDispatchedLog("agent:prompt", traceId, sessionId);
      } catch (error) {
        if (spanId) getAgentHostDeps().diagnostics?.endSpan(spanId, { error, category: "agent" });
        getAgentHostDeps().diagnostics?.record("agent", `agent:prompt failed: ${String(error)}`, {
          level: "error",
          sessionId: targetSession.sessionId,
          stack: error instanceof Error ? error.stack : undefined,
        });
        if (!(error instanceof Error && (/aborted/i.test(error.message) || error.name === "AbortError"))) {
          getAgentHostDeps().diagnostics?.writeIncident?.("agent.fatalError", {
            summary: `Agent prompt failed: ${error instanceof Error ? error.message : String(error)}`,
            category: "agent",
            sessionId: targetSession.sessionId,
            stack: error instanceof Error ? error.stack : undefined,
          });
        }
        console.error("[app] pi prompt.failed", { traceId, sessionId, error: String(error) });
        emitPluginEvent("agent/error", {
          sessionId: targetSession.sessionId,
          operation: "prompt",
          error: String(error),
        });
        emitRendererEvent("pi://error", { sessionId: targetSession.sessionId, error: String(error) });
        hostFailedLog("agent:prompt", traceId, error);
        throw error;
      } finally {
        abortBinding.release();
        if (busySet) state.setSessionBusy?.(targetSession.sessionId, false);
        if (!getSessionRunCoordinator().hasQueuedWork(targetSession.sessionId)) {
          finalizeTurnCompletionIfNeeded(targetSession, emitRendererEvent);
        }
        if (reservation) {
          await finishEnterpriseTurn(reservation, {
            succeeded: turnSucceeded,
            afterTokens: readSessionTokenTotals(targetSession),
          });
        }
      }
    },
    { signal: options?.signal, priority: "high" },
  );
}

async function promptContent(
  content: readonly NinsorAgentPromptContentPart[],
  mode: "queue" | "steer" = "queue",
  options?: { sessionId?: string; signal?: AbortSignal },
): Promise<PromptResult> {
  const targetSession = getSession(options?.sessionId);
  if (!targetSession) throw new Error("app-agent: session not initialized");
  if (options?.signal?.aborted) throw createAbortError(options.signal);

  const runContent = async (effectiveSignal?: AbortSignal): Promise<PromptResult> => {
    const abortBinding = bindAbortSignal(targetSession, effectiveSignal);
    let reservation: EnterpriseTurnReservation | null = null;
    let contentSucceeded = false;
    let busySet = false;
    try {
      await state.extensionsBound;
      abortBinding.throwIfAborted();
      const text = content
      .filter((part): part is { type: "text"; text: string } => part.type === "text")
      .map((part) => part.text)
      .join("");
      if (!text.trim() && !content.some((part) => part.type === "image" || part.type === "file")) {
        throw new Error("app-agent: prompt content must not be empty");
      }

  const docExtraction = await extractDocumentPromptBlocks(content);
  if (docExtraction.truncated) {
    emitPluginEvent("session/input-truncated", {
      sessionId: targetSession.sessionId,
      dropped: docExtraction.dropped,
      totalChars: docExtraction.totalChars,
      budget: DEFAULT_TRUNCATION_OPTIONS,
    });
  }
  const effectiveText = text + docExtraction.blocks.join("");
  const wireContent: Array<
    { type: "text"; text: string } | { type: "image"; data: string; mimeType: string }
  > = effectiveText.trim()
    ? [{ type: "text", text: effectiveText }]
    : [];
  for (const part of content) {
    if (part.type === "image") {
      wireContent.push({ type: "image", data: part.data, mimeType: part.mediaType });
    }
  }

  const { attachmentRefs, publicContent } = await persistAndMapPublicContent(
    state,
    targetSession.sessionId,
    content,
  );
  emitPluginEvent("session/input", {
    sessionId: targetSession.sessionId,
    content: publicContent,
    mode,
    ...(attachmentRefs.length > 0 ? { attachments: attachmentRefs } : {}),
  });
  const activeModel = (
    targetSession as unknown as {
      model?: { provider?: string; id?: string };
    }
  ).model ?? (state.model as { provider?: string; id?: string } | undefined);
  assertModelAllowedByLocalLock(activeModel);
  const contentCfg = getAgentRuntimeConfig();
  const safeEffectiveText = contentCfg.secretScrubberEnabled
    ? scrubSecretsFromText(effectiveText, contentCfg.customSecretPatterns).text
    : effectiveText;
  const safeWireContent = contentCfg.secretScrubberEnabled
    ? wireContent.map((part) =>
        part.type === "text" && typeof part.text === "string"
          ? { ...part, text: scrubSecretsFromText(part.text, contentCfg.customSecretPatterns).text }
          : part,
      )
    : wireContent;
  const beforeTokens = readSessionTokenTotals(targetSession);
  const isFollowUpWhileStreaming = targetSession.isStreaming && mode !== "steer";
  reservation = !targetSession.isStreaming || isFollowUpWhileStreaming
    ? await beginEnterpriseTurn({
        traceId: generateTraceId(),
        providerId: activeModel?.provider,
        modelId: activeModel?.id,
        promptText: safeEffectiveText,
        beforeTokens,
      })
    : (await enforceEnterprisePromptPolicy(formatQualifiedModelId(activeModel?.provider, activeModel?.id)), null);
  abortBinding.throwIfAborted();

  if (text.trim()) await writePromptHistory(text);
  state.setSessionBusy?.(targetSession.sessionId, true);
  busySet = true;
  try {
    void state.queueMirror;
    let isRetryAttempt = false;
    beginPromptRecovery(targetSession.sessionId);
    try {
      await runWithSelfHealing(
        selfHealingHooks(targetSession, effectiveSignal, async () => {
          const retry = isRetryAttempt;
          isRetryAttempt = true;
          await runSessionPromptAttempt(targetSession, retry, async () => {
            await targetSession.sendUserMessage(
              safeWireContent,
              mode === "steer" ? { deliverAs: "steer" } : { deliverAs: "followUp" },
            );
            if (isFollowUpWhileStreaming) {
              const waitFn = (targetSession as unknown as { waitForIdle?: () => Promise<void> }).waitForIdle;
              if (typeof waitFn === "function") {
                await waitFn.call(targetSession);
              }
            }
          });
          throwIfRecoverableAssistantFailure(targetSession, effectiveSignal);
        }),
      );
    } catch (healingError) {
      if (healingError instanceof RecoverableSessionError) {
        abortBinding.throwIfAborted();
        emitRecoverableTurnFailure(targetSession.sessionId, healingError.message);
        contentSucceeded = false;
        return {};
      }
      throw healingError;
    } finally {
      endPromptRecovery(targetSession.sessionId);
    }
    abortBinding.throwIfAborted();
    contentSucceeded = !getTrailingErrorAssistantMessage(targetSession);
    return {};
  } catch (error) {
    emitPluginEvent("agent/error", {
      sessionId: targetSession.sessionId,
      operation: "prompt",
      error: String(error),
    });
    emitRendererEvent("pi://error", { sessionId: targetSession.sessionId, error: String(error) });
    throw error;
  }
  } finally {
    abortBinding.release();
    if (busySet) state.setSessionBusy?.(targetSession.sessionId, false);
    if (!getSessionRunCoordinator().hasQueuedWork(targetSession.sessionId)) {
      finalizeTurnCompletionIfNeeded(targetSession, emitRendererEvent);
    }
    if (reservation) {
      await finishEnterpriseTurn(reservation, {
        succeeded: contentSucceeded,
        afterTokens: readSessionTokenTotals(targetSession),
      });
    }
  }
  };

  if (!targetSession.isStreaming && mode === "queue") {
    return getSessionRunCoordinator().schedule(targetSession.sessionId, "prompt", runContent, {
      signal: options?.signal,
      priority: "high",
    });
  }
  return runContent(options?.signal);
}

async function updateSessionQueue(
  sessionId: string,
  _itemId: string,
  action: { kind: "edit" | "remove" | "steer"; content?: readonly NinsorAgentPromptContentPart[] },
): Promise<{ accepted: true }> {
  const targetSession = getSession(sessionId);
  if (!targetSession || targetSession.sessionId !== sessionId)
    throw Object.assign(new Error(`session not found: ${sessionId}`), {
      code: "session-not-found",
    });
  if (action.kind === "remove") {
    targetSession.clearQueue();
  } else if (action.kind === "steer") {
    const text = (action.content ?? [])
      .filter((part): part is { type: "text"; text: string } => part.type === "text")
      .map((part) => part.text)
      .join("\n")
      .trim();
    if (text) await targetSession.steer(text);
  } else if (action.kind === "edit") {
    const text = (action.content ?? [])
      .filter((part): part is { type: "text"; text: string } => part.type === "text")
      .map((part) => part.text)
      .join("\n")
      .trim();
    targetSession.clearQueue();
    if (text) await targetSession.followUp(text);
  }
  const items = publicQueueItems(targetSession);
  if (state.queueMirror)
    state.queueMirror = items.map((value) => {
      const item = value as {
        mode: "queue" | "steer";
        content: Array<
          | { type: "text"; text: string }
          | { type: "image"; mediaType: string; data?: string; name?: string }
        >;
      };
      return {
        mode: item.mode,
        content: item.content.map((part) =>
          part.type === "text"
            ? { type: "text" as const, text: part.text }
            : {
                type: "image" as const,
                mediaType: part.mediaType,
                data: part.data ?? "",
                ...(part.name ? { name: part.name } : {}),
              },
        ),
      };
    });
  emitPluginEvent("session/queue-updated", { sessionId, action: action.kind, items });
  return { accepted: true };
}

async function readSessionAttachment(
  sessionId: string,
  attachmentId: string,
): Promise<StoredSessionAttachment> {
  if (!sessionId.trim() || !attachmentId.trim())
    throw Object.assign(new Error("sessionId and attachmentId are required"), {
      code: "bad-request",
    });
  return state.attachmentStore.read(sessionId, attachmentId);
}

async function steer(
  text: string,
  options?: { traceId?: string; sessionId?: string; signal?: AbortSignal },
): Promise<void> {
  const traceId = options?.traceId ?? generateTraceId();
  const targetSession = getSession(options?.sessionId);
  const sessionId = options?.sessionId ?? targetSession?.sessionId;
  hostReceivedLog("agent:steer", traceId, sessionId);
  if (!targetSession) {
    const err = new Error("app-agent: session not initialized");
    hostFailedLog("agent:steer", traceId, err);
    throw err;
  }
  // A steer during a live run keeps that run's trace; a steer outside a run starts one.
  if (!getActiveTrace(targetSession.sessionId)) beginTrace(targetSession.sessionId, traceId);
  let abortBinding: ReturnType<typeof bindAbortSignal>;
  try {
    abortBinding = bindAbortSignal(targetSession, options?.signal);
  } catch (err) {
    hostFailedLog("agent:steer", traceId, err);
    throw err;
  }
  try {
    await state.extensionsBound;
    abortBinding.throwIfAborted();
    const value = text.trim();
    if (!value) {
      throw new Error("app-agent: steer text must not be empty");
    }
    const activeModel = (
      targetSession as unknown as {
        model?: { provider?: string; id?: string };
      }
    ).model ?? (state.model as { provider?: string; id?: string } | undefined);
    await enforceEnterprisePromptPolicy(formatQualifiedModelId(activeModel?.provider, activeModel?.id));
    abortBinding.throwIfAborted();
    emitPluginEvent("session/steer", { sessionId: targetSession.sessionId, text: value });
    await targetSession.steer(value);
    abortBinding.throwIfAborted();
    hostDispatchedLog("agent:steer", traceId, sessionId);
  } catch (error) {
    hostFailedLog("agent:steer", traceId, error);
    throw error;
  } finally {
    abortBinding.release();
  }
}

async function followUp(
  text: string,
  options?: { traceId?: string; sessionId?: string; signal?: AbortSignal },
): Promise<void> {
  const traceId = options?.traceId ?? generateTraceId();
  const targetSession = getSession(options?.sessionId);
  const sessionId = options?.sessionId ?? targetSession?.sessionId;
  hostReceivedLog("agent:follow-up", traceId, sessionId);
  if (!targetSession) {
    const err = new Error("app-agent: session not initialized");
    hostFailedLog("agent:follow-up", traceId, err);
    throw err;
  }
  if (!getActiveTrace(targetSession.sessionId)) beginTrace(targetSession.sessionId, traceId);
  let abortBinding: ReturnType<typeof bindAbortSignal>;
  try {
    abortBinding = bindAbortSignal(targetSession, options?.signal);
  } catch (err) {
    hostFailedLog("agent:follow-up", traceId, err);
    throw err;
  }
  try {
    await state.extensionsBound;
    abortBinding.throwIfAborted();
    const value = text.trim();
    if (!value) {
      throw new Error("app-agent: follow-up text must not be empty");
    }
    const activeModel = (
      targetSession as unknown as {
        model?: { provider?: string; id?: string };
      }
    ).model ?? (state.model as { provider?: string; id?: string } | undefined);
    await enforceEnterprisePromptPolicy(formatQualifiedModelId(activeModel?.provider, activeModel?.id));
    abortBinding.throwIfAborted();
    emitPluginEvent("session/follow-up", { sessionId: targetSession.sessionId, text: value });
    await targetSession.followUp(value);
    abortBinding.throwIfAborted();
    hostDispatchedLog("agent:follow-up", traceId, sessionId);
  } catch (error) {
    hostFailedLog("agent:follow-up", traceId, error);
    throw error;
  } finally {
    abortBinding.release();
  }
}

export async function abort(options?: { traceId?: string; sessionId?: string }): Promise<void> {
  const traceId = options?.traceId ?? generateTraceId();
  const targetSession = getSession(options?.sessionId);
  const sessionId = options?.sessionId ?? targetSession?.sessionId;
  const coordinatorKey = targetSession?.sessionId ?? sessionId ?? "default";
  hostReceivedLog("agent:abort", traceId, sessionId);
  emitPluginEvent("agent/abort", { sessionId: targetSession?.sessionId });
  cancelPendingUiRequestsForSession(targetSession?.sessionId ?? sessionId);
  getSessionRunCoordinator().interrupt(coordinatorKey, "User aborted");
  try {
    const pendingAbort = activeAbortPromises.get(coordinatorKey);
    if (pendingAbort) {
      await pendingAbort;
    } else {
      await targetSession?.abort();
    }
    if (targetSession) state.setSessionBusy?.(targetSession.sessionId, false);
    hostDispatchedLog("agent:abort", traceId, sessionId);
  } catch (error) {
    hostFailedLog("agent:abort", traceId, error);
    throw error;
  }
}

export {
  getSession,
  onEvent,
  onPluginEvent,
  promptContent,
  updateSessionQueue,
  readSessionAttachment,
  steer,
  followUp,
};
