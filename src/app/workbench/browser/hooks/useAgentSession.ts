/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  useCallback,
  useEffect,
  useRef,
  type MutableRefObject,
} from "react";
import type { SessionUpdate } from "@app/shared-types";
import {
  subscribePiEvents,
  piCancel,
  type SurfaceEventLogReplayResponse,
} from "@app/ui-contract/pi-client";
import { isElectronBridgeUnavailable, recordRendererDiagnostic } from "@app/platform/electron-api";
import { useSessionStore } from "@app/ui-state/session-store";
import { usePermissionStore } from "@app/ui-state/permission-store";
import { useQuestionStore } from "@app/ui-state/question-store";
import { createUpdateCoalescer, type UpdateCoalescer } from "@/lib/stream/updateCoalescer";
import { createRendererLogger } from "@app/logging-renderer";
import { useAgentReplay } from "./useAgentReplay";
import { acceptTextShape, applyStreamBatch } from "./agentStreamCoalescer";
import { buildPiEventHandlers } from "./agentEventHandlers";

export { acceptTextShape };

const appLogger = createRendererLogger({
  devMode: ((typeof import.meta !== "undefined" && (import.meta as ImportMeta & { env?: { DEV?: boolean } }).env?.DEV) || false),
  name: "useAgentSession",
});

function isStreamDebugEnabled(): boolean {
  if (typeof localStorage === "undefined") return false;
  try { return localStorage.getItem("app.debug.stream") === "1"; }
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
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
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

  const {
    activeSessionId,
    piUnlistenRef,
    piReplayRef,
    replayEvents,
    advanceSince,
    reconnect,
    truncations,
    dismissTruncation,
    restoreTruncation,
    gateLivePiEvent,
    replayMissedPiEvents,
  } = useAgentReplay(appLogger);

  const setToastRef = useRef(setToast);
  setToastRef.current = setToast;
  const refreshModelsRef = useRef(refreshModels);
  refreshModelsRef.current = refreshModels;
  const handleAgentDiedRef = useRef(handleAgentDied);
  handleAgentDiedRef.current = handleAgentDied;

  const updateCoalescerRef = useRef<UpdateCoalescer<SessionUpdate & { __sessionId?: string }> | null>(null);
  const abortedRef = useRef(false);
  const textShapeRef = useRef<string | null>(null);
  const thoughtShapeRef = useRef<string | null>(null);
  const completedTurnSeqBySessionRef = useRef<Map<string, number>>(new Map());

  const STREAMING_WATCHDOG_MS = 90_000;
  const streamingWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const resetStreamingWatchdog = useCallback(() => {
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
      const permQueues = usePermissionStore.getState().queues;
      const questQueues = useQuestionStore.getState().queues;
      const hasPendingUserPrompt =
        Object.values(permQueues).some((q) => q.length > 0) ||
        Object.values(questQueues).some((q) => q.length > 0);
      if (hasRunningTool || hasPendingUserPrompt) {
        return;
      }
      console.warn("[App] streaming watchdog 90s timeout — finalising orphan message");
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
  }, []);

  const clearStreamingWatchdog = useCallback(() => {
    if (streamingWatchdogRef.current !== null) {
      clearTimeout(streamingWatchdogRef.current);
      streamingWatchdogRef.current = null;
    }
  }, []);

  useEffect(() => {
    textShapeRef.current = null;
    thoughtShapeRef.current = null;
    if (!useSessionStore.getState().streaming) {
      clearStreamingWatchdog();
    }
  }, [activeSessionId, clearStreamingWatchdog]);

  const buildHandlersRef = useRef<() => Parameters<typeof subscribePiEvents>[0]>(() =>
    buildPiEventHandlers({
      streamDebug: STREAM_DEBUG,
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
    }),
  );

  const subscribeOnce = useCallback(async (): Promise<boolean> => {
    try {
      const handlers = buildHandlersRef.current();
      if (!handlers) return false;
      const unlisten = await subscribePiEvents(handlers, { eventGate: gateLivePiEvent });
      piUnlistenRef.current = () => {
        try { unlisten(); } catch {}
        piUnlistenRef.current = null;
      };
      return true;
    } catch (err) {
      if (isElectronBridgeUnavailable(err)) {
        notifyBridgeUnavailable();
        appLogger.warn("bridge.subscribe.failed", {
          msg: "bridge.subscribe.failed",
          reason: (err as { reason?: string }).reason ?? "unknown",
        });
        return false;
      }
      throw err;
    }
  }, [notifyBridgeUnavailable, gateLivePiEvent, piUnlistenRef]);

  useEffect(() => {
    if (updateCoalescerRef.current === null) {
      updateCoalescerRef.current = createUpdateCoalescer((batch) =>
        applyStreamBatch(batch, {
          streamDebug: STREAM_DEBUG,
          textShapeRef,
          thoughtShapeRef,
          resetStreamingWatchdog,
          completedTurnSeqBySessionRef,
        }),
      );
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
          } catch {}
        }
      }
      clearStreamingWatchdog();
      try { piUnlistenRef.current?.(); } catch {}
      piUnlistenRef.current = null;
      updateCoalescerRef.current?.dispose();
      updateCoalescerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const resubscribe = useCallback(async (): Promise<void> => {
    try { piUnlistenRef.current?.(); } catch {}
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
        try { unlisten(); } catch {}
        piUnlistenRef.current = null;
      };
      await replayMissedPiEvents(handlers);
    } catch (e) {
      piReplayRef.current.fail();
      appLogger.warn("pi.resubscribe.failed", { msg: "pi.resubscribe.failed", err: String(e) });
    }
  }, [gateLivePiEvent, piReplayRef, piUnlistenRef, replayMissedPiEvents]);

  void cwdRef;

  return { resubscribe, replayEvents, advanceSince, reconnect, truncations, dismissTruncation, restoreTruncation };
}
