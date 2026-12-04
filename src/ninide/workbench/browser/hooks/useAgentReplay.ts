/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useRef, useState } from "react";
import {
  agentEventLogReplay,
  agentOnPluginEvent,
  agentSessionMessages,
  attachEventLogSurface,
  detachEventLogSurface,
  dispatchPiEvent,
  eventLogReplay,
  multiSurfaceSessionAcquire,
  multiSurfaceSessionRelease,
  restoreDocument,
  sessionEntriesToChatMessages,
  subscribePiEvents,
  type PiEventDelivery,
  type SurfaceEventLogReplayResponse,
} from "@ninide/ui-contract/pi-client";
import { createPiEventReplayCoordinator, detectReplayCoverageGap } from "@/lib/agent/piEventReplay";
import { useSessionStore } from "@ninide/ui-state/session-store";
import type { TruncationInfo } from "@/components/TruncationBanner";

export function useAgentReplay(appLogger: { warn: (msg: string, meta?: Record<string, unknown>) => void }) {
  const multiSurfaceIdRef = useRef(`renderer:${Math.random().toString(36).slice(2, 10)}`);
  const [truncations, setTruncations] = useState<Map<string, TruncationInfo>>(new Map());
  const dismissTruncation = useCallback(
    (sessionId: string) =>
      setTruncations((current) => {
        const next = new Map(current);
        next.delete(sessionId);
        return next;
      }),
    [],
  );
  const restoreTruncation = useCallback(
    async (sessionId: string) => {
      const truncation = truncations.get(sessionId);
      const result = await restoreDocument(sessionId, truncation?.sourceDocumentId);
      if (result.ok) dismissTruncation(sessionId);
    },
    [dismissTruncation, truncations],
  );

  const multiSurfaceGenerationRef = useRef<number | undefined>(undefined);
  const multiSurfaceSessionRef = useRef<string | undefined>(undefined);
  const eventLogCursorRef = useRef<string | undefined>(undefined);
  const replaySurfaceRef = useRef<string | undefined>(undefined);
  const piUnlistenRef = useRef<(() => void) | null>(null);
  const piReplayRef = useRef(createPiEventReplayCoordinator());

  const replayEvents = useCallback(async (surfaceId = multiSurfaceIdRef.current, sinceEventId = eventLogCursorRef.current) => {
    const sessionId = useSessionStore.getState().sessionId;
    if (!sessionId || sessionId.startsWith("__pending_")) {
      return { ok: false, code: "unknown-session", message: "no active session" } as SurfaceEventLogReplayResponse;
    }
    const result = await eventLogReplay(sessionId, surfaceId, sinceEventId, 50);
    if (result.ok) {
      eventLogCursorRef.current = result.nextCursor ?? eventLogCursorRef.current;
      replaySurfaceRef.current = surfaceId;
    }
    return result;
  }, []);

  const advanceSince = useCallback((eventId: string) => {
    eventLogCursorRef.current = eventId;
  }, []);

  const reconnect = useCallback(async () => {
    eventLogCursorRef.current = undefined;
    return replayEvents();
  }, [replayEvents]);

  useEffect(() => {
    let dispose: (() => void) | undefined;
    void agentOnPluginEvent((event) => {
      if ((event as { type?: string }).type !== "session/input-truncated") return;
      const payload = (event as { payload?: Record<string, unknown> }).payload ?? {};
      const sessionId = typeof payload.sessionId === "string" ? payload.sessionId : "";
      if (!sessionId) return;
      setTruncations((current) =>
        new Map(current).set(sessionId, {
          sessionId,
          truncatedAt: typeof payload.truncatedAt === "string" || typeof payload.truncatedAt === "number" ? payload.truncatedAt : Date.now(),
          byteCount: typeof payload.byteCount === "number" ? payload.byteCount : Number(payload.totalChars ?? 0),
          ...(typeof payload.sourceDocumentId === "string" ? { sourceDocumentId: payload.sourceDocumentId } : {}),
          ...(typeof payload.originalName === "string" ? { originalName: payload.originalName } : {}),
        }),
      );
    })
      .then((unlisten) => {
        dispose = unlisten;
      })
      .catch(() => undefined);
    return () => {
      dispose?.();
    };
  }, []);

  const activeSessionId = useSessionStore((state) => state.sessionId);
  useEffect(() => {
    const sessionId = useSessionStore.getState().sessionId;
    if (!sessionId || sessionId.startsWith("__pending_")) return;
    let cancelled = false;
    void multiSurfaceSessionAcquire(sessionId, multiSurfaceIdRef.current)
      .then((lease) => {
        if (!lease.ok) return;
        if (cancelled) {
          void multiSurfaceSessionRelease(lease.sessionId, lease.surfaceId, lease.generation);
          return;
        }
        multiSurfaceSessionRef.current = lease.sessionId;
        multiSurfaceGenerationRef.current = lease.generation;
        void attachEventLogSurface(sessionId, multiSurfaceIdRef.current)
          .then((attached) => {
            if (!(attached && typeof attached === "object" && "ok" in attached && attached.ok === false)) {
              void replayEvents(multiSurfaceIdRef.current, undefined);
            }
          })
          .catch(() => undefined);
      })
      .catch(() => undefined);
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
  }, [activeSessionId, replayEvents]);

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
          dispatch: () =>
            dispatchPiEvent(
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
  }, [appLogger]);

  return {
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
  };
}
