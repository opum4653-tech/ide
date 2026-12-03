/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
} from "react";
import { localize } from "@ninide/nls";
import type { SessionUpdate } from "@ninide/shared-types";
import type { PiEventDelivery } from "@ninide/ui-contract/pi-client";
import {
  subscribePiEvents,
  dispatchPiEvent,
  agentEventLogReplay,
  eventLogReplay,
  restoreDocument,
  agentOnPluginEvent,
  attachEventLogSurface,
  detachEventLogSurface,  agentSessionMessages,
  inferErrorCode as inferErrorCodeSafe,
  sessionEntriesToChatMessages,
  piSend,
  piCancel,
  piListWorkspaceRegistry,
  notificationAppend,
  multiSurfaceSessionAcquire,
  multiSurfaceSessionRelease,
  type SurfaceEventLogReplayResponse,
} from "@ninide/ui-contract/pi-client";
import { isElectronBridgeUnavailable, recordRendererDiagnostic } from "@ninide/platform/electron-api";
import { APP_BRAND_NAME } from "@ninide/platform/app-version";
import { createPiEventReplayCoordinator, detectReplayCoverageGap } from "@/lib/agent/piEventReplay";
import { useSessionStore, type ToolCallView } from "@ninide/ui-state/session-store";
import { useSessionsStore } from "@/stores/sessionsStore";
import { usePermissionStore } from "@ninide/ui-state/permission-store";
import { useQuestionStore } from "@ninide/ui-state/question-store";
import { useSubagentStore } from "@ninide/ui-state/subagent-store";
import { useMessageQueueStore, hasActiveItems } from "@/stores/messageQueueStore";
import { useProjectsStore } from "@ninide/ui-state/projects-store";
import { dispatchNotification } from "@/lib/notify/notifyChannels";
import { reportEvent } from "@/lib/telemetry/telemetryContract";
import { recordUsage, loadUsage, loadQuotaConfig } from "@ninide/platform/billing/usage-quota";
import { createUpdateCoalescer, type UpdateCoalescer } from "@/lib/stream/updateCoalescer";
import { friendlyError, formatPiError } from "@ninide/platform/error-format";
import { abandonInFlightStream } from "@/lib/agent/abandonStream";
import { withTrace, createRendererLogger } from "@ninide/logging-renderer";
import type {
  PermissionRequest,
  SubagentLiveEvent,
} from "@ninide/shared-types";
import type { QuestionRequest } from "@ninide/ui-state/question-store";

const appLogger = createRendererLogger({
  devMode: ((typeof import.meta !== "undefined" && (import.meta as ImportMeta & { env?: { DEV?: boolean } }).env?.DEV) || false),
  name: "useAgentSession",
});

export function acceptTextShape(
  shapeRef: { current: string | null },
  partType: string,
): boolean {
  if (shapeRef.current === null) {
    shapeRef.current = partType;
    return true;
  }
  return shapeRef.current === partType;
}

function isStreamDebugEnabled(): boolean {
  if (typeof localStorage === "undefined") return false;
  try { return localStorage.getItem("ninide.debug.stream") === "1"; }
  catch { return false; }
}
const STREAM_DEBUG = isStreamDebugEnabled();

export type ExtensionUiBySessionValue = {
  statuses: Record<string, string>;
  widgets: Record<string, string[]>;
  workingMessage?: string;
  workingVisible?: boolean;
  workingIndicator?: unknown;
  hiddenThinkingLabel?: string;
  toolsExpanded?: boolean;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnySetter = (value: any) => void;

export interface UseAgentSessionOptions {
   
  setTrustRequest: AnySetter;
  setTaskRefreshSignal: AnySetter;
  setExtensionTextBySession: AnySetter;
  setExtensionText: AnySetter;
  setExtensionTextNonce: AnySetter;
  setExtensionUiBySession: AnySetter;
  setWorkspaces: AnySetter;
  setTheme: AnySetter;

  setToast: (msg: string, opts?: any) => void;

  extensionTextBySessionRef: MutableRefObject<Record<string, string>>;

  refreshModels: () => Promise<void>;

  notifyBridgeUnavailable: () => void;

  handleAgentDied: (payload: { reason: string }) => void;

  cwdRef: MutableRefObject<string>;
  currentModelIdRef: MutableRefObject<string | undefined>;
}

export interface UseAgentSessionReturn {
  replayEvents: (surfaceId?: string, sinceEventId?: string) => Promise<SurfaceEventLogReplayResponse>;
  truncations: Map<string, import("@/components/TruncationBanner").TruncationInfo>;
  dismissTruncation: (sessionId: string) => void;
  restoreTruncation: (sessionId: string) => Promise<void>;
  advanceSince: (eventId: string) => void;
  reconnect: () => Promise<SurfaceEventLogReplayResponse | null>;

  resubscribe: () => Promise<void>;
}

export function useAgentSession(options: UseAgentSessionOptions): UseAgentSessionReturn {
  const {
    setTrustRequest,
    setTaskRefreshSignal,
    setExtensionTextBySession,
    setExtensionText,
    setExtensionTextNonce,
    setExtensionUiBySession,
    setWorkspaces,
    setTheme,
    setToast,
    extensionTextBySessionRef,
    refreshModels,
    notifyBridgeUnavailable,
    handleAgentDied,
    cwdRef,
    currentModelIdRef,
  } = options;

  const multiSurfaceIdRef = useRef(`renderer:${Math.random().toString(36).slice(2, 10)}`);
  const [truncations, setTruncations] = useState<Map<string, import("@/components/TruncationBanner").TruncationInfo>>(new Map());
  const dismissTruncation = useCallback((sessionId: string) => setTruncations((current) => { const next = new Map(current); next.delete(sessionId); return next; }), []);
  const restoreTruncation = useCallback(async (sessionId: string) => {
    const truncation = truncations.get(sessionId);
    const result = await restoreDocument(sessionId, truncation?.sourceDocumentId);
    if (result.ok) dismissTruncation(sessionId);
  }, [dismissTruncation, truncations]);

  const multiSurfaceGenerationRef = useRef<number | undefined>(undefined);
  const multiSurfaceSessionRef = useRef<string | undefined>(undefined);
  const eventLogCursorRef = useRef<string | undefined>(undefined);
  const replaySurfaceRef = useRef<string | undefined>(undefined);
  const replayEvents = useCallback(async (surfaceId = multiSurfaceIdRef.current, sinceEventId = eventLogCursorRef.current) => {
    const sessionId = useSessionStore.getState().sessionId;
    if (!sessionId || sessionId.startsWith("__pending_")) return { ok: false, code: "unknown-session", message: "no active session" } as SurfaceEventLogReplayResponse;
    const result = await eventLogReplay(sessionId, surfaceId, sinceEventId, 50);
    if (result.ok) { eventLogCursorRef.current = result.nextCursor ?? eventLogCursorRef.current; replaySurfaceRef.current = surfaceId; }
    return result;
  }, []);
  const advanceSince = useCallback((eventId: string) => { eventLogCursorRef.current = eventId; }, []);
  const reconnect = useCallback(async () => { eventLogCursorRef.current = undefined; return replayEvents(); }, [replayEvents]);

  useEffect(() => {
    let dispose: (() => void) | undefined;
    void agentOnPluginEvent((event) => {
      if ((event as { type?: string }).type !== "session/input-truncated") return;
      const payload = (event as { payload?: Record<string, unknown> }).payload ?? {};
      const sessionId = typeof payload.sessionId === "string" ? payload.sessionId : "";
      if (!sessionId) return;
      setTruncations((current) => new Map(current).set(sessionId, {
        sessionId,
        truncatedAt: typeof payload.truncatedAt === "string" || typeof payload.truncatedAt === "number" ? payload.truncatedAt : Date.now(),
        byteCount: typeof payload.byteCount === "number" ? payload.byteCount : Number(payload.totalChars ?? 0),
        ...(typeof payload.sourceDocumentId === "string" ? { sourceDocumentId: payload.sourceDocumentId } : {}),
        ...(typeof payload.originalName === "string" ? { originalName: payload.originalName } : {}),
      }));
    }).then((unlisten) => { dispose = unlisten; }).catch(() => undefined);
    return () => { dispose?.(); };
  }, []);
  const activeSessionId = useSessionStore((state) => state.sessionId);

  useEffect(() => {
    const sessionId = useSessionStore.getState().sessionId;
    if (!sessionId || sessionId.startsWith("__pending_")) return;
    let cancelled = false;
    void multiSurfaceSessionAcquire(sessionId, multiSurfaceIdRef.current).then((lease) => {
      if (!lease.ok) return;
      if (cancelled) {
        void multiSurfaceSessionRelease(lease.sessionId, lease.surfaceId, lease.generation);
        return;
      }
      multiSurfaceSessionRef.current = lease.sessionId;
      multiSurfaceGenerationRef.current = lease.generation;
      void attachEventLogSurface(sessionId, multiSurfaceIdRef.current).then((attached) => {
        if (!(attached && typeof attached === "object" && "ok" in attached && attached.ok === false)) void replayEvents(multiSurfaceIdRef.current, undefined);
      }).catch(() => undefined);
    }).catch(() => undefined);
    return () => {
      cancelled = true;
      const leasedSession = multiSurfaceSessionRef.current;
      const generation = multiSurfaceGenerationRef.current;
      multiSurfaceSessionRef.current = undefined;
      multiSurfaceGenerationRef.current = undefined;
      if (leasedSession) void multiSurfaceSessionRelease(leasedSession, multiSurfaceIdRef.current, generation);
      if (leasedSession) void detachEventLogSurface(leasedSession, multiSurfaceIdRef.current);
      eventLogCursorRef.current = undefined;
    };
  }, [activeSessionId]);

  const setToastRef = useRef(setToast);
  setToastRef.current = setToast;

  const refreshModelsRef = useRef(refreshModels);
  refreshModelsRef.current = refreshModels;

  const handleAgentDiedRef = useRef(handleAgentDied);
  handleAgentDiedRef.current = handleAgentDied;

  const updateCoalescerRef = useRef<UpdateCoalescer<SessionUpdate & { __sessionId?: string }> | null>(null);

  const piUnlistenRef = useRef<(() => void) | null>(null);
   
  const piReplayRef = useRef(createPiEventReplayCoordinator());

  const abortedRef = useRef(false);

  const STREAMING_WATCHDOG_MS = 90_000;
  const streamingWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resetStreamingWatchdog = () => {
    if (streamingWatchdogRef.current !== null) {
      clearTimeout(streamingWatchdogRef.current);
    }
    streamingWatchdogRef.current = setTimeout(() => {

      streamingWatchdogRef.current = null;
      const store = useSessionStore.getState();
      if (!store.streaming) return;
      const activeMsg = store.streamingMessageId
        ? store.messages.find((m) => m.id === store.streamingMessageId)
        : undefined;
      const hasRunningTool = Boolean(
        activeMsg?.parts.some((p) => p.kind === "tool_call" && p.toolCall.status === "in_progress"),
      );
      if (hasRunningTool) {
        resetStreamingWatchdog();
        return;
      }
      // eslint-disable-next-line no-console
      console.warn("[NinIDE] streaming watchdog 90s timeout — finalising orphan message");
      recordRendererDiagnostic({
        level: "warn",
        category: "agent",
        message: "Streaming watchdog 90s timeout — finalising stalled assistant turn",
        sessionId: store.sessionId ?? undefined,
      });

      void import("@/lib/agent/abandonStream").then(({ abandonInFlightStream }) => {
        const sid = store.sessionId;
        if (sid) {

          abandonInFlightStream({
            sessionId: sid,
            reason: "watchdog-15s",
            error: {
              message: "The AI request stopped responding. The current turn was ended. Try again or reload the app.",
              code: "network_error",
            },
          });
        }
      });
    }, STREAMING_WATCHDOG_MS);
  };

  const textShapeRef = useRef<string | null>(null);
   
  const thoughtShapeRef = useRef<string | null>(null);

  const clearStreamingWatchdog = () => {
    if (streamingWatchdogRef.current !== null) {
      clearTimeout(streamingWatchdogRef.current);
      streamingWatchdogRef.current = null;
    }
  };

  useEffect(() => {
    textShapeRef.current = null;
    thoughtShapeRef.current = null;
    if (!useSessionStore.getState().streaming) {
      clearStreamingWatchdog();
    }
  }, [activeSessionId]);

  const buildHandlersRef = useRef<() => Parameters<typeof subscribePiEvents>[0]>(() => {
    return {
      onUpdate: (u: unknown) => {
        if (STREAM_DEBUG) console.log("[NinIDE] pi://update:", u);
        updateCoalescerRef.current?.push(u as SessionUpdate & { __sessionId?: string });
      },
      onPermission: (p: { sessionId: string; options?: { title?: string }[] }) => {

        reportEvent("permission_request", "warn", { sessionId: p.sessionId });
        usePermissionStore.getState().request(p as unknown as PermissionRequest);
        void notificationAppend(
          "permission",
          p.options?.[0]?.title ?? localize("agent.permissionRequest", "Tool execution permission request"),
          undefined,
          p.sessionId,
          "warn",
        );
      },
      onComplete: (p: { sessionId: string; stopReason?: string; errorMessage?: string; usage?: { promptTokens?: number; completionTokens?: number } }) => {
        if (p.stopReason === "error" || p.stopReason === "rate_limit") {

          console.warn("[NinIDE] pi turn completed with failure stopReason", p);

          const rawDetail = p.errorMessage ?? "";
          const code = rawDetail ? inferErrorCodeSafe(rawDetail) : p.stopReason === "rate_limit" ? "rate_limit_error" : undefined;
          const bannerMsg =
            formatPiError(rawDetail) ??
            (rawDetail ? `Turn failed: ${rawDetail}` : "Turn failed. Please retry.");
          reportEvent("turn_error", "error", { sessionId: p.sessionId, stopReason: p.stopReason });
          const currentSessionId = useSessionStore.getState().sessionId;
          if (!currentSessionId || !p.sessionId || p.sessionId === currentSessionId) {
            clearStreamingWatchdog();
            abortedRef.current = true;
            const hasConversationTurn = useSessionStore.getState().messages.length > 0;
            if (hasConversationTurn) {
              useSessionStore.getState().abandonStreamingMessage(
                rawDetail || "Turn failed",
                { message: rawDetail || "Turn failed", ...(code ? { code } : {}) },
              );
              useSessionStore.getState().setError(null);
            } else {
              useSessionStore.getState().setError(bannerMsg);
            }
            useSessionStore.getState().setStreaming(false);
            textShapeRef.current = null;
            thoughtShapeRef.current = null;
          } else {
            useSessionStore.getState().abandonBackgroundStreaming(
              p.sessionId,
              rawDetail || "Turn failed",
              { message: rawDetail || "Turn failed", ...(code ? { code } : {}) },
            );
          }
          useSessionsStore.getState().upsert({ sessionId: p.sessionId, status: "failed" });
          void notificationAppend(
            "turn_error",
            `Turn failed (${(rawDetail || p.stopReason || "error").slice(0, 80)})`,
            undefined,
            p.sessionId,
            "warn",
          );
          return;
        }
        reportEvent("session_complete", "info", { sessionId: p.sessionId, stopReason: p.stopReason });
        const currentSessionId = useSessionStore.getState().sessionId;
        if (currentSessionId && p.sessionId && p.sessionId !== currentSessionId) {
          useSessionStore.getState().finishBackgroundStreaming(p.sessionId, {
            modelId: currentModelIdRef.current,
            outputTokens: p.usage?.completionTokens,
            inputTokens: p.usage?.promptTokens,
          });
          useSessionsStore.getState().upsert({ sessionId: p.sessionId, status: "failed" });
          return;
        }

        const preState = useSessionStore.getState();
        if (!preState.streaming && !preState.streamingMessageId) return;

        clearStreamingWatchdog();
        abortedRef.current = true;

        useSessionStore.getState().finishStreamingMessage({
          modelId: currentModelIdRef.current,
          outputTokens: p.usage?.completionTokens,

          inputTokens: p.usage?.promptTokens,
        });
        useSessionStore.getState().setStreaming(false);

        textShapeRef.current = null;
        thoughtShapeRef.current = null;
        useSessionsStore.getState().upsert({ sessionId: p.sessionId, status: "completed" });
        if (p.usage && (p.usage.promptTokens || p.usage.completionTokens)) {
          recordUsage(loadUsage(), {
            modelId: currentModelIdRef.current ?? "unknown",
            promptTokens: p.usage.promptTokens ?? 0,
            completionTokens: p.usage.completionTokens ?? 0,
          }, loadQuotaConfig() ?? undefined);
        }
        void notificationAppend(
          "session_complete",
          localize("agent.sessionComplete", "Session completed ({0})", p.stopReason ?? "end_turn"),
          undefined,
          p.sessionId,
          "info",
        );
        void dispatchNotification({
          title: localize("agent.sessionCompleteTitle", "{0} session completed", APP_BRAND_NAME),
          body: localize("agent.sessionCompleteBody", "Session {0} completed ({1})", p.sessionId.slice(0, 8), p.stopReason ?? "end_turn"),
          level: "info",
          sessionId: p.sessionId,
        }).catch(() => {   });

        const q = useMessageQueueStore.getState().getQueue(p.sessionId);
        if (hasActiveItems(q)) {
          const next = useMessageQueueStore.getState().shiftNext(p.sessionId);
          if (next) {
            useSessionsStore.getState().upsert({ sessionId: p.sessionId, status: "working" });

            const isFocused = useSessionStore.getState().sessionId === p.sessionId;
            if (isFocused) {
              useSessionStore.getState().pushOptimisticUser(next.text);
              useSessionStore.getState().setStreaming(true);
            }
            piSend(p.sessionId, next.text).catch((e) => {
              if (useSessionStore.getState().sessionId === p.sessionId) {
                useSessionStore.getState().setError(friendlyError(e));
              }
              useSessionsStore.getState().upsert({ sessionId: p.sessionId, status: "failed" });
            });
          }
        }
      },
      onSummary: (p: { sessionId: string; title: string; traceId?: string }) => {
        const log = p.traceId ? withTrace(appLogger, p.traceId) : appLogger;
        log.info("pi://summary", { msg: "pi.summary.received", traceId: p.traceId, sessionId: p.sessionId, title: p.title });
        useSessionsStore.getState().upsert({
          sessionId: p.sessionId,
          title: p.title,
          updatedAt: new Date().toISOString(),
        });
        const allProjects = useProjectsStore.getState().projects;
        for (const project of allProjects) {
          if (project.conversations.some((c) => c.sessionId === p.sessionId)) {
            useProjectsStore.getState().updateConversationTitle(project.id, p.sessionId, p.title);
            break;
          }
        }
        void notificationAppend(
          "summary",
          localize("agent.sessionTitled", "Generated session title: {0}", p.title),
          undefined,
          p.sessionId,
          "info",
        );
      },
      onFolderTrust: (p: unknown) => {
        const req = (p ?? {}) as { cwd?: string; reason?: string };
        if (typeof req.cwd !== "string" || req.cwd.length === 0) return;
        setTrustRequest({ cwd: req.cwd, reason: req.reason });
        void notificationAppend(
          "folder_trust",
          localize("agent.folderTrustRequest", "Folder trust requested: {0}", req.cwd ?? "(unknown)"),
          req.reason,
          undefined,
          "warn",
        );
      },
      onPlanMode: (p: unknown) => {
        const payload = (p ?? {}) as { enabled?: boolean };
        if (typeof payload.enabled === "boolean") {
          useSessionStore.getState().setPlanMode(payload.enabled);
          void notificationAppend(
            "plan_mode",
            payload.enabled ? localize("agent.enteredPlanMode", "Entered Plan Mode") : localize("agent.exitedPlanMode", "Exited Plan Mode"),
            undefined,
            undefined,
            "info",
          );
        }
      },
      onMcpStatus: (p: unknown) => {
        void notificationAppend(
          "mcp_status",
          localize("agent.mcpStatusChanged", "MCP connector status changed"),
          typeof p === "string" ? p : JSON.stringify(p).slice(0, 200),
          undefined,
          "info",
        );
      },
      onModelsUpdate: () => {
        void refreshModelsRef.current();
        void notificationAppend(
          "models_update",
          localize("agent.modelsUpdated", "Model list updated"),
          undefined,
          undefined,
          "info",
        );
      },
      onTaskUpdate: () => {
        setTaskRefreshSignal((n: number) => n + 1);
        void notificationAppend(
          "task_update",
          localize("agent.taskStatusChanged", "Background task status changed"),
          undefined,
          undefined,
          "info",
        );
      },
      onQuestion: (q: unknown) => {

        useQuestionStore.getState().request(q as unknown as QuestionRequest);
      },
      onAgentDied: (payload: { reason: string }) => {
        handleAgentDiedRef.current(payload);
      },
      onSubagent: (e: unknown) => {

        useSubagentStore.getState().applyEvent(e as SubagentLiveEvent);
      },
      onTurnError: (e: { traceId?: string; sessionId: string; kind: string; detail?: string }) => {
        const log = e.traceId ? withTrace(appLogger, e.traceId) : appLogger;
        log.warn("pi://turn-error", { msg: "pi.turn-error.received", traceId: e.traceId, sessionId: e.sessionId, kind: e.kind });
        const currentSessionId = useSessionStore.getState().sessionId;
        if (currentSessionId && e.sessionId && e.sessionId !== currentSessionId) return;

        const rawDetail = e.detail ?? "";
        const inferredCode = rawDetail ? inferErrorCodeSafe(rawDetail) : undefined;
        const code = inferredCode ?? (e.kind === "rate_limit" ? "rate_limit_error" : undefined);
        const bannerMsg =
          formatPiError(rawDetail) ??
          (e.kind === "rate_limit"
            ? "Rate limit reached while running tools. Wait 1-2 minutes and retry or start a shorter chat."
            : rawDetail
              ? `Turn failed: ${rawDetail}`
              : "Turn failed. Please retry.");
        reportEvent("turn_error", "error", { sessionId: e.sessionId, kind: e.kind });
        recordRendererDiagnostic({
          level: "error",
          category: "agent",
          message: `Agent turn error (${e.kind}): ${e.detail ?? "Turn failed"}`,
          sessionId: e.sessionId,
        });

        const cardMessage =
          rawDetail ||
          (e.kind === "rate_limit"
            ? "Rate limit reached while running tools."
            : "Turn failed. Please retry.");
        if (useSessionStore.getState().messages.length > 0) {
          abandonInFlightStream({
            sessionId: e.sessionId,
            reason: `turn-error: ${e.kind ?? "error"}`,
            error: { message: cardMessage, ...(code ? { code } : {}) },
          });
          useSessionStore.getState().setError(null);
        } else {
          useSessionStore.getState().setError(bannerMsg);
        }
      },
      onExtensionUi: (event: { sessionId?: string; method: string; key?: string; text?: string; statusKey?: string; widgetKey?: string; widgetLines?: string[]; widgetPlacement?: string; content?: string[]; statusText?: string; message?: string; visible?: boolean; options?: unknown; label?: string; expanded?: boolean; title?: string; theme?: string; value?: string }) => {
        const sid = event.sessionId ?? useSessionStore.getState().sessionId;
        if (event.sessionId && event.sessionId !== useSessionStore.getState().sessionId) return;
        if (event.method === "setEditorText") {
          const text = event.text ?? "";
          if (sid) setExtensionTextBySession((prev: Record<string, string>) => ({ ...prev, [sid]: text }));
          setExtensionText(text);
          setExtensionTextNonce((nonce: number) => nonce + 1);
        } else if (event.method === "pasteToEditor") {

          const text = event.value ?? `${extensionTextBySessionRef.current[sid ?? ""] ?? ""}${event.text ?? ""}`;
          if (sid) setExtensionTextBySession((prev: Record<string, string>) => ({ ...prev, [sid]: text }));
          setExtensionText(text);
          setExtensionTextNonce((nonce: number) => nonce + 1);
        } else if (event.method === "notify" && event.message) {
          setToastRef.current(event.message);
        } else if (sid) {
          setExtensionUiBySession((prev: Record<string, ExtensionUiBySessionValue>) => {
            const current = prev[sid] ?? { statuses: {}, widgets: {} };
            const next: ExtensionUiBySessionValue = { ...current };
            if (event.method === "setStatus" && event.key) {
              next.statuses = { ...current.statuses };
              if (event.text) next.statuses[event.key] = event.text;
              else delete next.statuses[event.key];
            } else if (event.method === "setWidget" && event.key) {
              next.widgets = { ...current.widgets };
              if (event.content?.length) next.widgets[event.key] = event.content;
              else delete next.widgets[event.key];
            } else if (event.method === "setWorkingMessage") next.workingMessage = event.message;
            else if (event.method === "setWorkingVisible") next.workingVisible = event.visible;
            else if (event.method === "setWorkingIndicator") next.workingIndicator = event.options;
            else if (event.method === "setHiddenThinkingLabel") next.hiddenThinkingLabel = event.label;
            else if (event.method === "setToolsExpanded") next.toolsExpanded = event.expanded;
            else if (event.method === "setTitle" && event.title) document.title = event.title;
            else if (event.method === "setTheme" && (event.theme === "light" || event.theme === "dark")) setTheme(event.theme as "light" | "dark");
            return { ...prev, [sid]: next };
          });
        }
      },
      onPluginEvent: (event: { type: string; payload?: { requestId?: string; sessionId?: string } }) => {
        if (event.type === "workspace/changed") {
          void piListWorkspaceRegistry().then((registry) => {
            useSessionsStore.getState().setWorkspaces(registry.items);
            setWorkspaces(registry.items);
          }).catch(() => {   });
          return;
        }
      },

      onRequestResolved: (payload: unknown) => {
        const resolved = (payload ?? {}) as { kind?: string; requestId?: string; sessionId?: string };
        if (!resolved.requestId) return;
        if (resolved.kind === "permission") {
          usePermissionStore.getState().dismiss(resolved.requestId, resolved.sessionId);
        } else {
          useQuestionStore.getState().dismiss(resolved.requestId, resolved.sessionId);
        }
      },
    } as Parameters<typeof subscribePiEvents>[0];
  });

  const gateLivePiEvent = useCallback((delivery: PiEventDelivery): boolean => {

    return piReplayRef.current.acceptLive(delivery.payload, delivery.dispatch);
  }, []);

  const replayMissedPiEvents = useCallback(async (handlers: Parameters<typeof subscribePiEvents>[0]): Promise<void> => {
    const sessionId = useSessionStore.getState().sessionId;
    if (!sessionId || sessionId.startsWith("__pending_")) {
      piReplayRef.current.finish([]);
      return;
    }
    const fromSequence = piReplayRef.current.cursor();
    try {
      const result = await agentEventLogReplay(sessionId, fromSequence, 2000);
      const gap = detectReplayCoverageGap(fromSequence, result.entries, result.cursor);
      if (gap) {

        appLogger.warn("pi.replay.gap", {
          msg: "pi.replay.gap",
          sessionId,
          fromSequence,
          earliestSequence: gap.earliestSequence,
          missing: gap.missing,
        });
        try {
          const entries = await agentSessionMessages(sessionId);
          const { messages: history } = sessionEntriesToChatMessages(entries);
          useSessionStore.getState().loadHistoryMessages(
            sessionId,
            history as unknown as import("@ninide/ui-state/session-store").ChatMessage[],
          );
        } catch (historyError) {
          appLogger.warn("pi.replay.gap.history-failed", {
            msg: "pi.replay.gap.history-failed",
            sessionId,
            err: String(historyError),
          });
        }
      }
      const replayed = result.entries
        .filter((entry) => entry.type.startsWith("renderer/"))
        .map((entry) => ({
          sequence: entry.sequence,
          dispatch: () => dispatchPiEvent(
            handlers,
            entry.type.slice("renderer/".length),
            entry.payload,
          ),
        }));
      piReplayRef.current.finish(replayed);
    } catch (error) {
      piReplayRef.current.fail();
      appLogger.warn("pi.replay.failed", {
        msg: "pi.replay.failed",
        sessionId,
        fromSequence,
        err: String(error),
      });
    }
  }, []);

  const subscribeOnce = useCallback(async (): Promise<boolean> => {
    try {
      const handlers = buildHandlersRef.current();
      if (!handlers) return false;
      const unlisten = await subscribePiEvents(handlers, { eventGate: gateLivePiEvent });
      piUnlistenRef.current = () => {
        try { unlisten(); } catch {   }
        piUnlistenRef.current = null;
      };

      return true;
    } catch (err) {
      if (isElectronBridgeUnavailable(err)) {
        notifyBridgeUnavailable();
        appLogger.warn("bridge.subscribe.failed", { msg: "bridge.subscribe.failed", reason: (err as { reason?: string }).reason ?? "unknown" });
        return false;
      }
      throw err;
    }
  }, [notifyBridgeUnavailable, gateLivePiEvent]);

  useEffect(() => {
    if (updateCoalescerRef.current === null) {
      updateCoalescerRef.current = createUpdateCoalescer((batch) => {

        for (const u of batch) {

          try {
          const store = useSessionStore.getState();
          const sid = (u as { __sessionId?: string }).__sessionId ?? store.sessionId;
          if (sid && sid !== store.sessionId) {
            const bgType = (u as { type?: string }).type;
            if (bgType === "agent_message_chunk") {
              const content = (u as { content?: Array<{ type?: string; text?: string }> }).content ?? [];
              for (const part of content) {
                if (part.type === "text_start") {
                  store.completeBackgroundThoughts(sid);
                }
                if ((part.type === "text_delta" || part.type === "text") && part.text) {
                  store.applyBackgroundDelta(sid, part.text, "text");
                }
              }
            } else if (bgType === "agent_thought_chunk") {
              const content = (u as { content?: Array<{ type?: string; text?: string }> }).content ?? [];
              for (const part of content) {
                if (part.type === "thinking_end") {
                  store.completeBackgroundThoughts(sid);
                }
                if ((part.type === "thinking_delta" || part.type === "text") && part.text) {
                  store.applyBackgroundDelta(sid, part.text, "thought");
                }
              }
            } else if (bgType === "tool_call" || bgType === "tool_call_update") {
              const tc = u as unknown as ToolCallView;
              if (tc.toolCallId) {
                store.applyBackgroundToolCall(sid, tc);
              }
            } else if (bgType === "usage_update") {
              const usage = u as { promptTokens?: number; completionTokens?: number; inputTokens?: number; outputTokens?: number };
              store.applyBackgroundUsage(sid, {
                inputTokens: usage.inputTokens ?? usage.promptTokens,
                outputTokens: usage.outputTokens ?? usage.completionTokens,
              });
            }
            continue;
          }
          if (STREAM_DEBUG) {
            console.log("[NinIDE] APPLY update:", {
              type: (u as { type?: string }).type,
              storeSessionId: store.sessionId,
              streamingMessageId: store.streamingMessageId,
            });
          }
          const t = (u as { type?: string }).type;
          switch (t) {
            case "agent_message_chunk": {
              const content = (u as { content?: Array<{ type?: string; text?: string; id?: string; contentIndex?: number; content?: string }> }).content ?? [];
              for (const part of content) {

                const partType = part.type;
                if (partType === "text_start") {
                  store.completeStreamingThoughts();
                  store.applyPhaseEvent({ type: "text_delta" });
                }
                if ((partType === "text_delta" || partType === "text") && part.text
                  && acceptTextShape(textShapeRef, partType)) {
                  if (!store.streamingMessageId) store.beginStreamingMessage();

                  resetStreamingWatchdog();
                  store.applyPhaseEvent({ type: "text_delta" });
                  store.appendStreamingDelta(part.text);
                }

              }
              break;
            }
            case "agent_thought_chunk": {
              const content = (u as { content?: Array<{ type?: string; text?: string; id?: string; contentIndex?: number; deferred?: boolean }> }).content ?? [];
              for (const part of content) {

                const partType = part.type;
                if (partType === "thinking_start") {
                  store.applyPhaseEvent({ type: "thought_delta" });
                }
                if (partType === "thinking_end") {
                  store.completeStreamingThoughts();
                }
                if ((partType === "thinking_delta" || partType === "text") && part.text
                  && acceptTextShape(thoughtShapeRef, partType)) {
                  if (!store.streamingMessageId) store.beginStreamingMessage();
                  resetStreamingWatchdog();
                  store.applyPhaseEvent({ type: "thought_delta" });

                  store.appendStreamingDelta(part.text, "thought");
                }

              }
              break;
            }
            case "usage_update": {

              const usagePayload = u as {
                usage?: { promptTokens?: number; completionTokens?: number; totalTokens?: number };
                errorMessage?: string;
                reason?: string;
              };
              if (usagePayload.errorMessage) {

                const raw = usagePayload.errorMessage;
                const code = inferErrorCodeSafe(raw);
                useSessionStore.getState().abandonStreamingMessage(
                  `usage-error: ${raw}`,
                  { message: raw, ...(code ? { code } : {}) },
                );
              }

              break;
            }
            case "tool_call": {
              const tc = u as unknown as {
                toolCallId: string;
                title: string;
                kind: string;
                status: "in_progress" | "completed" | "failed";
                content: unknown;
                rawInput: unknown;
              };

              resetStreamingWatchdog();
              store.completeStreamingThoughts();
              store.applyPhaseEvent({ type: "tool_start", toolCallId: tc.toolCallId, toolName: tc.kind || tc.title });
              const startedAt = Date.now();

              const streamingId = useSessionStore.getState().streamingMessageId;
              if (!streamingId) {
                store.beginStreamingMessage();
              }
              const targetId = useSessionStore.getState().streamingMessageId;
              if (!targetId) break;

              useSessionStore.setState((s) => {
                let loc = s.toolCallIndex.get(tc.toolCallId);
                if (!loc) {
                  for (let mi = s.messages.length - 1; mi >= 0; mi--) {
                    const pi = s.messages[mi].parts.findIndex(
                      (p) => p.kind === "tool_call" && p.toolCall.toolCallId === tc.toolCallId,
                    );
                    if (pi !== -1) {
                      loc = { messageIdx: mi, partIdx: pi };
                      break;
                    }
                  }
                }

                if (loc && s.messages[loc.messageIdx]?.parts[loc.partIdx]?.kind === "tool_call") {
                  const existingMsg = s.messages[loc.messageIdx];
                  const existingPart = existingMsg.parts[loc.partIdx] as Extract<typeof existingMsg.parts[number], { kind: "tool_call" }>;
                  const prevTc = existingPart.toolCall;
                  const nextContent =
                    Array.isArray(tc.content) && tc.content.length > 0
                      ? (tc.content as never)
                      : prevTc.content;
                  const hasNewRawInput =
                    tc.rawInput !== undefined &&
                    tc.rawInput !== null &&
                    !(typeof tc.rawInput === "object" && !Array.isArray(tc.rawInput) && Object.keys(tc.rawInput as Record<string, unknown>).length === 0);
                  const newParts = [...existingMsg.parts];
                  newParts[loc.partIdx] = {
                    kind: "tool_call",
                    toolCall: {
                      ...prevTc,
                      title: tc.title || prevTc.title,
                      kind: tc.kind || prevTc.kind,
                      status: prevTc.status !== "in_progress" ? prevTc.status : (tc.status || prevTc.status),
                      content: nextContent,
                      ...(hasNewRawInput ? { rawInput: tc.rawInput } : {}),
                    },
                  };
                  const newMessages = [...s.messages];
                  newMessages[loc.messageIdx] = { ...existingMsg, parts: newParts };
                  const newToolCallIndex = new Map(s.toolCallIndex);
                  newToolCallIndex.set(tc.toolCallId, loc);
                  return { messages: newMessages, toolCallIndex: newToolCallIndex };
                }

                const messageIdx = s.messages.findIndex((m) => m.id === targetId);
                if (messageIdx === -1) return s;
                const msg = s.messages[messageIdx];
                const partIdx = msg.parts.length;
                const toolCallPart = {
                  kind: "tool_call" as const,
                  toolCall: {
                    toolCallId: tc.toolCallId,
                    title: tc.title,
                    kind: tc.kind,
                    status: tc.status,
                    startedAt,
                    content: Array.isArray(tc.content) ? (tc.content as never) : [],
                    ...(tc.rawInput != null ? { rawInput: tc.rawInput } : {}),
                  },
                };
                const newMessages = [...s.messages];
                newMessages[messageIdx] = { ...msg, parts: [...msg.parts, toolCallPart] };
                const newToolCallIndex = new Map(s.toolCallIndex);
                newToolCallIndex.set(tc.toolCallId, { messageIdx, partIdx });
                return { messages: newMessages, toolCallIndex: newToolCallIndex };
              });
              break;
            }
            case "tool_call_update": {
              resetStreamingWatchdog();
              const upd = u as {
                toolCallId: string;
                update?: Record<string, unknown>;
                status?: "in_progress" | "completed" | "failed";
                content?: unknown;
              };
              const toolCallId = upd.toolCallId;
              const status = upd.status;
              if (status === "completed" || status === "failed") {
                store.applyPhaseEvent({ type: "tool_end", toolCallId, status });
              }
              const content = upd.content;
              const partial = Boolean(upd.update?.partial);
              const partialResult = upd.update?.partialResult;
              const rawInputUpdate = upd.update?.rawInput;

              useSessionStore.setState((s) => {
                const loc = s.toolCallIndex.get(toolCallId);
                if (!loc) return s;
                const { messageIdx, partIdx } = loc;
                const msg = s.messages[messageIdx];
                if (!msg) return s;
                const part = msg.parts[partIdx];
                if (!part || part.kind !== "tool_call") return s;
                const toolCall = part.toolCall as typeof part.toolCall & { partial?: boolean; partialResult?: unknown };

                const reachedTerminal =
                  (status === "completed" || status === "failed") &&
                  toolCall.completedAt === undefined;
                const hasRawInput =
                  rawInputUpdate !== undefined &&
                  rawInputUpdate !== null &&
                  !(typeof rawInputUpdate === "object" && !Array.isArray(rawInputUpdate) && Object.keys(rawInputUpdate as Record<string, unknown>).length === 0);
                const newParts = [...msg.parts];
                newParts[partIdx] = {
                  kind: "tool_call",
                  toolCall: {
                    ...toolCall,
                    ...(status ? { status } : {}),
                    ...(hasRawInput ? { rawInput: rawInputUpdate } : {}),
                    ...(reachedTerminal ? { completedAt: Date.now(), partial: false } : {}),
                    ...(Array.isArray(content) ? { content: content as never } : {}),
                    ...(partial ? { partial: true, partialResult } : {}),
                  },
                };
                const newMessages = [...s.messages];
                newMessages[messageIdx] = { ...msg, parts: newParts };
                return { messages: newMessages };
              });
              break;
            }
            case "plan": {
              const planUpdate = u as { plan?: unknown };
              const nextPlan = (planUpdate?.plan ?? null) as never;
              store.setPlan(nextPlan);
              if (nextPlan && (nextPlan as { entries?: unknown[] }).entries && (nextPlan as { entries: unknown[] }).entries.length > 0 && !store.planMode) {
                store.setPlanMode(true);
              }
              break;
            }
          }
          } catch (err) {

            if (STREAM_DEBUG) {
              console.warn("[NinIDE] coalescer update failed:", {
                type: (u as { type?: string }).type,
                error: err instanceof Error ? err.message : String(err),
              });
            }
          }
        }
      });
    }

    void (async () => {
      await subscribeOnce();
    })();

    return () => {

      const store = useSessionStore.getState();
      if (store.streaming && !abortedRef.current) {
        const sid = store.sessionId;
        if (sid && !sid.startsWith("__pending_")) {
          try {
            void piCancel(sid);
          } catch {
             
          }
        }
      }

      clearStreamingWatchdog();
      try { piUnlistenRef.current?.(); } catch {   }
      piUnlistenRef.current = null;
      updateCoalescerRef.current?.dispose();
      updateCoalescerRef.current = null;
    };

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const resubscribe = useCallback(async (): Promise<void> => {

    try { piUnlistenRef.current?.(); } catch {   }
    piUnlistenRef.current = null;
    piReplayRef.current.begin();
    try {
      const handlers = buildHandlersRef.current();
      if (!handlers) {
        piReplayRef.current.fail();
        return;
      }
      const unlisten = await subscribePiEvents(handlers, { eventGate: gateLivePiEvent });
      piUnlistenRef.current = () => {
        try { unlisten(); } catch {   }
        piUnlistenRef.current = null;
      };
      await replayMissedPiEvents(handlers);
    } catch (e) {
      piReplayRef.current.fail();
      appLogger.warn("pi.resubscribe.failed", { msg: "pi.resubscribe.failed", err: String(e) });
    }
  }, [gateLivePiEvent, replayMissedPiEvents]);

  void cwdRef;

  return { resubscribe, replayEvents, advanceSince, reconnect, truncations, dismissTruncation, restoreTruncation };
}
