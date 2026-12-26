/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { MutableRefObject } from "react";
import { LRUCache } from "lru-cache";
import { localize } from "@app/nls";
import type { PermissionRequest, SessionUpdate, SubagentLiveEvent } from "@app/sharedTypes";
import {
  inferErrorCode as inferErrorCodeSafe,
  notificationAppend,
  ninsorAgentListWorkspaceRegistry,
  ninsorAgentSend,
  ninsorAgentSendContent,
  type subscribeNinsorEvents,
} from "@app/contract/ninsorAgentClient";
import { recordRendererDiagnostic } from "@app/platform/electronApi";
import { APP_BRAND_NAME } from "@app/platform/appVersion";
import { friendlyError, formatNinsorError } from "@app/platform/errorFormat";
import { loadQuotaConfig, loadUsage, recordUsage } from "@app/platform/billing/usageQuota";
import { withTrace } from "@app/loggingRenderer";
import { clearSessionTurnCancelled, useSessionStore } from "@app/state/sessionStore";
import { useLiveStatusStore } from "@app/state/liveStatusStore";
import { useSessionsStore } from "@/stores/sessionsStore";
import { usePermissionStore } from "@app/state/permissionStore";
import { useQuestionStore, type QuestionRequest } from "@app/state/questionStore";
import { useSubagentStore } from "@app/state/subagentStore";
import { useMessageQueueStore, hasActiveItems } from "@/stores/messageQueueStore";
import { useProjectsStore } from "@app/state/projectsStore";
import { dispatchNotification } from "@/lib/notify/notifyChannels";
import { reportEvent } from "@/lib/telemetry/telemetryContract";
import { abandonInFlightStream } from "@/lib/agent/abandonStream";
import type { UpdateCoalescer } from "@/lib/stream/updateCoalescer";
import type { ExtensionUiBySessionValue } from "./useAgentSession";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnySetter = (value: any) => void;

function recordCompletedTurnSeq(
  map: Pick<Map<string, number>, "get" | "set" | "delete"> | undefined,
  sessionId: string | undefined,
  sessionSequence: number | undefined,
): void {
  if (!map || !sessionId || typeof sessionSequence !== "number") return;
  const prev = map.get(sessionId) ?? 0;
  if (sessionSequence > prev) {
    if (map instanceof Map) map.delete(sessionId);
    map.set(sessionId, sessionSequence);
  } else if (map instanceof Map && map.has(sessionId)) {
    const cur = map.get(sessionId)!;
    map.delete(sessionId);
    map.set(sessionId, cur);
  }
  if (map instanceof Map) {
    while (map.size > 512) {
      const oldestKey = map.keys().next().value;
      if (oldestKey === undefined) break;
      map.delete(oldestKey);
    }
  }
}

export type CompletedTurnSeqTracker = Pick<Map<string, number>, "get" | "set"> | LRUCache<string, number>;

export interface BuildNinsorEventHandlersDeps {
  streamDebug: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  appLogger: any;
  updateCoalescerRef: MutableRefObject<UpdateCoalescer<SessionUpdate & { __sessionId?: string }> | null>;
  clearStreamingWatchdog: () => void;
  abortedRef: MutableRefObject<boolean>;
  textShapeRef: MutableRefObject<string | null>;
  thoughtShapeRef: MutableRefObject<string | null>;
  currentModelIdRef: MutableRefObject<string | undefined>;
  refreshModelsRef: MutableRefObject<() => Promise<void>>;
  handleAgentDiedRef: MutableRefObject<(payload: { reason: string }) => void>;
  extensionTextBySessionRef: MutableRefObject<Record<string, string>>;
  completedTurnSeqBySessionRef?: MutableRefObject<Pick<Map<string, number>, "get" | "set" | "delete">>;
  setToastRef: MutableRefObject<(msg: string, opts?: unknown) => void>;
  setTrustRequest: AnySetter;
  setTaskRefreshSignal: AnySetter;
  setExtensionTextBySession: AnySetter;
  setExtensionText: AnySetter;
  setExtensionTextNonce: AnySetter;
  setExtensionUiBySession: AnySetter;
  setWorkspaces: AnySetter;
  setTheme: AnySetter;
}

export function buildNinsorEventHandlers(deps: BuildNinsorEventHandlersDeps): Parameters<typeof subscribeNinsorEvents>[0] {
  const {
    streamDebug,
    appLogger,
    updateCoalescerRef,
    clearStreamingWatchdog,
    abortedRef,
    textShapeRef,
    thoughtShapeRef,
    currentModelIdRef,
    refreshModelsRef,
    handleAgentDiedRef,
    extensionTextBySessionRef,
    completedTurnSeqBySessionRef,
    setToastRef,
    setTrustRequest,
    setTaskRefreshSignal,
    setExtensionTextBySession,
    setExtensionText,
    setExtensionTextNonce,
    setExtensionUiBySession,
    setWorkspaces,
    setTheme,
  } = deps;

  return {
    onUpdate: (u: unknown) => {
      if (streamDebug) console.log("[App] pi://update:", u);
      updateCoalescerRef.current?.push(u as SessionUpdate & { __sessionId?: string });
    },
    onPermission: (p: { sessionId: string; options?: { title?: string }[] }) => {
      clearStreamingWatchdog();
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
    onComplete: (p: { sessionId: string; stopReason?: string; errorMessage?: string; durationMs?: number; sessionSequence?: number; usage?: { promptTokens?: number; completionTokens?: number } }) => {
      updateCoalescerRef.current?.flush();
      recordCompletedTurnSeq(completedTurnSeqBySessionRef?.current, p.sessionId, p.sessionSequence);
      clearSessionTurnCancelled(p.sessionId);
      if (p.stopReason === "error" || p.stopReason === "rate_limit") {
        console.warn("[App] pi turn completed with failure stopReason", p);
        const rawDetail = p.errorMessage ?? "";
        const code = rawDetail ? inferErrorCodeSafe(rawDetail) : p.stopReason === "rate_limit" ? "rate_limit_error" : undefined;
        const bannerMsg =
          formatNinsorError(rawDetail) ??
          (rawDetail ? `Turn failed: ${rawDetail}` : "Turn failed. Please retry.");
        reportEvent("turn_error", "error", { sessionId: p.sessionId, stopReason: p.stopReason });
        const currentSessionId = useSessionStore.getState().sessionId;
        if (!currentSessionId || !p.sessionId || p.sessionId === currentSessionId) {
          clearStreamingWatchdog();
          abortedRef.current = true;
          const state = useSessionStore.getState();
          const hasConversationTurn = state.messages.length > 0;
          const hadStreaming = Boolean(state.streamingMessageId);
          if (hasConversationTurn || hadStreaming) {
            state.abandonStreamingMessage(
              rawDetail || "Turn failed",
              { message: rawDetail || "Turn failed", ...(code ? { code } : {}) },
            );
            state.setError(null);
          } else {
            state.setError(bannerMsg);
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
        useSessionsStore.getState().patchExisting({ sessionId: p.sessionId, status: "failed" });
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
      const isForeground = !currentSessionId || !p.sessionId || p.sessionId === currentSessionId;
      if (!isForeground) {
        useSessionStore.getState().finishBackgroundStreaming(p.sessionId, {
          modelId: currentModelIdRef.current,
          outputTokens: p.usage?.completionTokens,
          inputTokens: p.usage?.promptTokens,
          durationMs: p.durationMs,
        });
        useSessionStore.getState().bumpArtifacts();
        useSessionStore.getState().bumpTasks();
        useSessionsStore.getState().patchExisting({ sessionId: p.sessionId, status: "completed" });
      } else {
        const preState = useSessionStore.getState();
        if (!preState.streaming && !preState.streamingMessageId) {
          if (p.sessionId && preState.runningSessionIds.has(p.sessionId)) {
            useSessionStore.getState().setSessionStreaming(p.sessionId, false);
          }
          useSessionStore.getState().bumpArtifacts();
          useSessionStore.getState().bumpTasks();
          return;
        }
        clearStreamingWatchdog();
        abortedRef.current = true;
        useSessionStore.getState().finishStreamingMessage({
          modelId: currentModelIdRef.current,
          outputTokens: p.usage?.completionTokens,
          inputTokens: p.usage?.promptTokens,
          durationMs: p.durationMs,
        });
        useSessionStore.getState().setStreaming(false);
        textShapeRef.current = null;
        thoughtShapeRef.current = null;
        useSessionStore.getState().bumpArtifacts();
        useSessionStore.getState().bumpTasks();
        useSessionsStore.getState().patchExisting({ sessionId: p.sessionId, status: "completed" });
      }
      if (p.usage && (p.usage.promptTokens || p.usage.completionTokens)) {
        recordUsage(loadUsage(), {
          modelId: currentModelIdRef.current ?? "unknown",
          promptTokens: p.usage.promptTokens ?? 0,
          completionTokens: p.usage.completionTokens ?? 0,
        }, loadQuotaConfig() ?? undefined);
      }
      const isLengthCutoff = p.stopReason === "length";
      void notificationAppend(
        "session_complete",
        isLengthCutoff
          ? localize("agent.sessionTruncated", "Output token limit reached — send continue to resume")
          : localize("agent.sessionComplete", "Session completed ({0})", p.stopReason ?? "end_turn"),
        undefined,
        p.sessionId,
        isLengthCutoff ? "warn" : "info",
      );
      void dispatchNotification({
        title: localize("agent.sessionCompleteTitle", "{0} session completed", APP_BRAND_NAME),
        body: localize("agent.sessionCompleteBody", "Session {0} completed ({1})", p.sessionId.slice(0, 8), p.stopReason ?? "end_turn"),
        level: "info",
        sessionId: p.sessionId,
      }).catch(() => {});

      const q = useMessageQueueStore.getState().getQueue(p.sessionId);
      if (hasActiveItems(q)) {
        const next = useMessageQueueStore.getState().shiftNext(p.sessionId);
        if (next) {
          useSessionsStore.getState().patchExisting({ sessionId: p.sessionId, status: "working" });
          const isFocused = useSessionStore.getState().sessionId === p.sessionId;
          if (isFocused) {
            if (next.content && next.content.length > 0) {
              useSessionStore.getState().pushOptimisticUserContent(next.content);
            } else {
              useSessionStore.getState().pushOptimisticUser(next.text);
            }
            useSessionStore.getState().setStreaming(true);
          } else {
            const parts =
              next.content && next.content.length > 0
                ? next.content
                : [{ type: "text" as const, text: next.text }];
            useSessionStore.getState().pushOptimisticToSession(p.sessionId, parts, true);
          }
          const sendPromise =
            next.content && next.content.length > 0
              ? ninsorAgentSendContent(p.sessionId, next.content, { mode: "queue" })
              : ninsorAgentSend(p.sessionId, next.text);
          sendPromise.catch((e) => {
            if (useSessionStore.getState().sessionId === p.sessionId) {
              useSessionStore.getState().popOptimistic();
              useSessionStore.getState().setStreaming(false);
              useSessionStore.getState().setError(friendlyError(e));
            } else {
              useSessionStore.getState().setSessionStreaming(p.sessionId, false);
              useSessionStore.getState().setSessionError(p.sessionId, friendlyError(e));
            }
            useSessionsStore.getState().patchExisting({ sessionId: p.sessionId, status: "failed" });
          });
        }
      }
    },
    onSummary: (p: { sessionId: string; title: string; traceId?: string }) => {
      const nextTitle = (p.title ?? "").trim();
      if (!nextTitle || nextTitle === "App") return;
      const log = p.traceId ? withTrace(appLogger, p.traceId) : appLogger;
      log.info("pi://summary", { msg: "pi.summary.received", traceId: p.traceId, sessionId: p.sessionId, title: nextTitle });
      useSessionsStore.getState().patchExisting({ sessionId: p.sessionId, title: nextTitle, updatedAt: new Date().toISOString() });
      const allProjects = useProjectsStore.getState().projects;
      for (const project of allProjects) {
        if (project.conversations.some((c) => c.sessionId === p.sessionId)) {
          useProjectsStore.getState().updateConversationTitle(project.id, p.sessionId, nextTitle);
          break;
        }
      }
      void notificationAppend(
        "summary",
        localize("agent.sessionTitled", "Generated session title: {0}", nextTitle),
        undefined,
        p.sessionId,
        "info",
      );
    },
    onFolderTrust: (p: unknown) => {
      const req = (p ?? {}) as { cwd?: string; reason?: string; trusted?: boolean };
      if (typeof req.cwd !== "string" || req.cwd.length === 0) return;
      if (typeof req.trusted === "boolean") {
        useLiveStatusStore.getState().setFolderTrust(req.cwd, req.trusted);
      } else {
        useLiveStatusStore.getState().bumpFolderTrust();
        setTrustRequest({ cwd: req.cwd, reason: req.reason });
      }
      void notificationAppend(
        "folder_trust",
        localize("agent.folderTrustRequest", "Folder trust requested: {0}", req.cwd ?? "(unknown)"),
        req.reason,
        undefined,
        "warn",
      );
    },
    onPermissionMode: (p: unknown) => {
      const mode =
        typeof p === "string"
          ? p
          : p && typeof p === "object" && typeof (p as { mode?: unknown }).mode === "string"
            ? (p as { mode: string }).mode
            : null;
      if (mode) useLiveStatusStore.getState().setPermissionMode(mode);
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
      useLiveStatusStore.getState().setMcpStatus(p);
      void notificationAppend(
        "mcp_status",
        localize("agent.mcpStatusChanged", "MCP connector status changed"),
        typeof p === "string" ? p : JSON.stringify(p).slice(0, 200),
        undefined,
        "info",
      );
    },
    onModelsUpdate: () => {
      useLiveStatusStore.getState().bumpProviders();
      void refreshModelsRef.current();
      void notificationAppend("models_update", localize("agent.modelsUpdated", "Model list updated"), undefined, undefined, "info");
    },
    onTaskUpdate: () => {
      setTaskRefreshSignal((n: number) => n + 1);
      useSessionStore.getState().bumpTasks();
      void notificationAppend("task_update", localize("agent.taskStatusChanged", "Background task status changed"), undefined, undefined, "info");
    },
    onQuestion: (q: unknown) => {
      clearStreamingWatchdog();
      useQuestionStore.getState().request(q as unknown as QuestionRequest);
    },
    onAgentDied: (payload: { reason: string }) => {
      handleAgentDiedRef.current(payload);
    },
    onSubagent: (e: unknown) => {
      useSubagentStore.getState().applyEvent(e as SubagentLiveEvent);
    },
    onTurnError: (e: { traceId?: string; sessionId: string; kind: string; detail?: string; sessionSequence?: number }) => {
      recordCompletedTurnSeq(completedTurnSeqBySessionRef?.current, e.sessionId, e.sessionSequence);
      clearSessionTurnCancelled(e.sessionId);
      const log = e.traceId ? withTrace(appLogger, e.traceId) : appLogger;
      log.warn("pi://turn-error", { msg: "pi.turn-error.received", traceId: e.traceId, sessionId: e.sessionId, kind: e.kind });
      const currentSessionId = useSessionStore.getState().sessionId;
      const isForeground = !currentSessionId || !e.sessionId || e.sessionId === currentSessionId;
      const rawDetail = e.detail ?? "";
      const inferredCode = rawDetail ? inferErrorCodeSafe(rawDetail) : undefined;
      const code = inferredCode ?? (e.kind === "rate_limit" ? "rate_limit_error" : undefined);
      const bannerMsg =
        formatNinsorError(rawDetail) ??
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
        (e.kind === "rate_limit" ? "Rate limit reached while running tools." : "Turn failed. Please retry.");
      const targetMessages = isForeground
        ? useSessionStore.getState().messages
        : (useSessionStore.getState().sessionSlices[e.sessionId]?.messages ?? []);
      if (targetMessages.length > 0) {
        abandonInFlightStream({
          sessionId: e.sessionId,
          reason: `turn-error: ${e.kind ?? "error"}`,
          error: { message: cardMessage, ...(code ? { code } : {}) },
        });
        useSessionStore.getState().setSessionError(e.sessionId, null);
      } else {
        useSessionStore.getState().setSessionStreaming(e.sessionId, false);
        useSessionStore.getState().setSessionError(e.sessionId, bannerMsg);
      }
    },
    onExtensionUi: (event: { sessionId?: string; method: string; key?: string; text?: string; message?: string; visible?: boolean; options?: unknown; label?: string; expanded?: boolean; title?: string; theme?: string; value?: string; content?: string[] }) => {
      const foregroundSessionId = useSessionStore.getState().sessionId;
      const sid = event.sessionId ?? foregroundSessionId;
      const isForeground = !event.sessionId || event.sessionId === foregroundSessionId;
      if (event.method === "setEditorText") {
        const text = event.text ?? "";
        if (sid) setExtensionTextBySession((prev: Record<string, string>) => ({ ...prev, [sid]: text }));
        if (isForeground) {
          setExtensionText(text);
          setExtensionTextNonce((nonce: number) => nonce + 1);
        }
      } else if (event.method === "pasteToEditor") {
        const text = event.value ?? `${extensionTextBySessionRef.current[sid ?? ""] ?? ""}${event.text ?? ""}`;
        if (sid) setExtensionTextBySession((prev: Record<string, string>) => ({ ...prev, [sid]: text }));
        if (isForeground) {
          setExtensionText(text);
          setExtensionTextNonce((nonce: number) => nonce + 1);
        }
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
          else if (event.method === "setTitle" && event.title && isForeground) document.title = event.title;
          else if (event.method === "setTheme" && (event.theme === "light" || event.theme === "dark") && isForeground) setTheme(event.theme as "light" | "dark");
          return { ...prev, [sid]: next };
        });
      }
    },
    onPluginEvent: (event: { type: string; payload?: { requestId?: string; sessionId?: string } }) => {
      if (event.type === "workspace/changed") {
        void ninsorAgentListWorkspaceRegistry().then((registry) => {
          useSessionsStore.getState().setWorkspaces(registry.items);
          setWorkspaces(registry.items);
        }).catch(() => {});
        return;
      }
      if (event.type === "session/artifacts-changed") {
        const sid = event.payload?.sessionId;
        if (!sid || sid === useSessionStore.getState().sessionId) {
          useSessionStore.getState().bumpArtifacts();
        }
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
  } as Parameters<typeof subscribeNinsorEvents>[0];
}
