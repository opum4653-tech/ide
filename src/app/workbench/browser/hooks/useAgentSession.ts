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
import { LRUCache } from "lru-cache";
import type { SessionUpdate } from "@app/sharedTypes";
import {
  subscribeNinsorEvents,
  ninsorAgentCancel,
  type SurfaceEventLogReplayResponse,
} from "@app/contract/ninsorAgentClient";
import { isElectronBridgeUnavailable, recordRendererDiagnostic } from "@app/platform/electronApi";
import { useSessionStore } from "@app/state/sessionStore";
import { usePermissionStore } from "@app/state/permissionStore";
import { useQuestionStore } from "@app/state/questionStore";
import { createUpdateCoalescer, type UpdateCoalescer } from "@/lib/stream/updateCoalescer";
import { createRendererLogger } from "@app/loggingRenderer";
import { useAgentReplay } from "./useAgentReplay";
import { acceptTextShape, applyStreamBatch } from "./agentStreamCoalescer";
import { buildNinsorEventHandlers } from "./agentEventHandlers";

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
    ninsorAgentUnlistenRef,
    ninsorAgentReplayRef,
    replayEvents,
    advanceSince,
    reconnect,
    truncations,
    dismissTruncation,
    restoreTruncation,
    gateLiveNinsorEvent,
    replayMissedNinsorEvents,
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
  const completedTurnSeqBySessionRef = useRef<Pick<Map<string, number>, "get" | "set" | "delete">>(
    new LRUCache<string, number>({ max: 512 }) as unknown as Pick<Map<string, number>, "get" | "set" | "delete">,
  );

  // Stream completion and idle timeouts are governed directly by pi-coding-agent
  // (httpIdleTimeoutMs, auto_retry, and agent_settled) without a custom renderer timer.
  const resetStreamingWatchdog = useCallback(() => {}, []);
  const clearStreamingWatchdog = useCallback(() => {}, []);

  useEffect(() => {
    textShapeRef.current = null;
    thoughtShapeRef.current = null;
    if (!useSessionStore.getState().streaming) {
      clearStreamingWatchdog();
    }
  }, [activeSessionId, clearStreamingWatchdog]);

  const buildHandlersRef = useRef<() => Parameters<typeof subscribeNinsorEvents>[0]>(() =>
    buildNinsorEventHandlers({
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

  const subscribeOnce = useCallback(async (isCancelled?: () => boolean): Promise<boolean> => {
    try {
      const handlers = buildHandlersRef.current();
      if (!handlers) return false;
      const unlisten = await subscribeNinsorEvents(handlers, { eventGate: gateLiveNinsorEvent });
      if (isCancelled?.()) {
        try { unlisten(); } catch {}
        return false;
      }
      ninsorAgentUnlistenRef.current?.();
      ninsorAgentUnlistenRef.current = () => {
        try { unlisten(); } catch {}
        ninsorAgentUnlistenRef.current = null;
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
  }, [notifyBridgeUnavailable, gateLiveNinsorEvent, ninsorAgentUnlistenRef]);

  useEffect(() => {
    let cancelled = false;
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
      await subscribeOnce(() => cancelled);
    })();

    return () => {
      cancelled = true;
      const store = useSessionStore.getState();
      if (store.streaming && !abortedRef.current) {
        const sid = store.sessionId;
        if (sid && !sid.startsWith("__pending_")) {
          try {
            void ninsorAgentCancel(sid);
          } catch {}
        }
      }
      clearStreamingWatchdog();
      try { ninsorAgentUnlistenRef.current?.(); } catch {}
      ninsorAgentUnlistenRef.current = null;
      updateCoalescerRef.current?.dispose();
      updateCoalescerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const resubscribe = useCallback(async (): Promise<void> => {
    try { ninsorAgentUnlistenRef.current?.(); } catch {}
    ninsorAgentUnlistenRef.current = null;
    ninsorAgentReplayRef.current.begin();
    try {
      const handlers = buildHandlersRef.current();
      if (!handlers) {
        ninsorAgentReplayRef.current.fail();
        return;
      }
      const unlisten = await subscribeNinsorEvents(handlers, { eventGate: gateLiveNinsorEvent });
      ninsorAgentUnlistenRef.current = () => {
        try { unlisten(); } catch {}
        ninsorAgentUnlistenRef.current = null;
      };
      await replayMissedNinsorEvents(handlers);
    } catch (e) {
      ninsorAgentReplayRef.current.fail();
      appLogger.warn("pi.resubscribe.failed", { msg: "pi.resubscribe.failed", err: String(e) });
    }
  }, [gateLiveNinsorEvent, ninsorAgentReplayRef, ninsorAgentUnlistenRef, replayMissedNinsorEvents]);

  void cwdRef;

  return { resubscribe, replayEvents, advanceSince, reconnect, truncations, dismissTruncation, restoreTruncation };
}
