/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { MutableRefObject } from "react";
import { localize } from "@ninide/nls";
import type { PermissionRequest, SessionUpdate, SubagentLiveEvent } from "@ninide/shared-types";
import {
  inferErrorCode as inferErrorCodeSafe,
  notificationAppend,
  piListWorkspaceRegistry,
  piSend,
  piSendContent,
  type subscribePiEvents,
} from "@ninide/ui-contract/pi-client";
import { recordRendererDiagnostic } from "@ninide/platform/electron-api";
import { APP_BRAND_NAME } from "@ninide/platform/app-version";
import { friendlyError, formatPiError } from "@ninide/platform/error-format";
import { loadQuotaConfig, loadUsage, recordUsage } from "@ninide/platform/billing/usage-quota";
import { withTrace } from "@ninide/logging-renderer";
import { useSessionStore } from "@ninide/ui-state/session-store";
import { useSessionsStore } from "@/stores/sessionsStore";
import { usePermissionStore } from "@ninide/ui-state/permission-store";
import { useQuestionStore, type QuestionRequest } from "@ninide/ui-state/question-store";
import { useSubagentStore } from "@ninide/ui-state/subagent-store";
import { useMessageQueueStore, hasActiveItems } from "@/stores/messageQueueStore";
import { useProjectsStore } from "@ninide/ui-state/projects-store";
import { dispatchNotification } from "@/lib/notify/notifyChannels";
import { reportEvent } from "@/lib/telemetry/telemetryContract";
import { abandonInFlightStream } from "@/lib/agent/abandonStream";
import type { UpdateCoalescer } from "@/lib/stream/updateCoalescer";
import type { ExtensionUiBySessionValue } from "./useAgentSession";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnySetter = (value: any) => void;

export interface BuildPiEventHandlersDeps {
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

export function buildPiEventHandlers(deps: BuildPiEventHandlersDeps): Parameters<typeof subscribePiEvents>[0] {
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
      if (streamDebug) console.log("[NinIDE] pi://update:", u);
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
      updateCoalescerRef.current?.flush();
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
        useSessionsStore.getState().upsert({ sessionId: p.sessionId, status: "completed" });
        return;
      }
      const preState = useSessionStore.getState();
      if (!preState.streaming && !preState.streamingMessageId) {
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
      });
      useSessionStore.getState().setStreaming(false);
      textShapeRef.current = null;
      thoughtShapeRef.current = null;
      useSessionStore.getState().bumpArtifacts();
      useSessionStore.getState().bumpTasks();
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
      }).catch(() => {});

      const q = useMessageQueueStore.getState().getQueue(p.sessionId);
      if (hasActiveItems(q)) {
        const next = useMessageQueueStore.getState().shiftNext(p.sessionId);
        if (next) {
          useSessionsStore.getState().upsert({ sessionId: p.sessionId, status: "working" });
          const isFocused = useSessionStore.getState().sessionId === p.sessionId;
          if (isFocused) {
            if (next.content && next.content.length > 0) {
              useSessionStore.getState().pushOptimisticUserContent(next.content);
            } else {
              useSessionStore.getState().pushOptimisticUser(next.text);
            }
            useSessionStore.getState().setStreaming(true);
          }
          const sendPromise =
            next.content && next.content.length > 0
              ? piSendContent(p.sessionId, next.content, { mode: "queue" })
              : piSend(p.sessionId, next.text);
          sendPromise.catch((e) => {
            if (useSessionStore.getState().sessionId === p.sessionId) {
              useSessionStore.getState().popOptimistic();
              useSessionStore.getState().setStreaming(false);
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
      useSessionsStore.getState().upsert({ sessionId: p.sessionId, title: p.title, updatedAt: new Date().toISOString() });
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
      void notificationAppend("models_update", localize("agent.modelsUpdated", "Model list updated"), undefined, undefined, "info");
    },
    onTaskUpdate: () => {
      setTaskRefreshSignal((n: number) => n + 1);
      useSessionStore.getState().bumpTasks();
      void notificationAppend("task_update", localize("agent.taskStatusChanged", "Background task status changed"), undefined, undefined, "info");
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
        (e.kind === "rate_limit" ? "Rate limit reached while running tools." : "Turn failed. Please retry.");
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
    onExtensionUi: (event: { sessionId?: string; method: string; key?: string; text?: string; message?: string; visible?: boolean; options?: unknown; label?: string; expanded?: boolean; title?: string; theme?: string; value?: string; content?: string[] }) => {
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
  } as Parameters<typeof subscribePiEvents>[0];
}
