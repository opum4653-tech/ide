import { useCallback, useEffect, useRef, useState } from "react";
import { agentOnPluginEvent } from "../lib/agent/pi-client";
import {
  createTruncationAccumulator,
  type TruncationAccumulator,
  type TruncationPluginEvent,
} from "../lib/agent/truncation-accumulator";
import type {
  TruncationEvent,
  TruncationSummary,
} from "../lib/agent/truncation-event-parser";

 













export interface UseTruncationPanelResult {
  events: TruncationEvent[];
  summary: TruncationSummary;
  clear: () => void;
}

export function useTruncationPanel(): UseTruncationPanelResult {
  const accumulatorRef = useRef<TruncationAccumulator | null>(null);
  if (accumulatorRef.current === null) {
    accumulatorRef.current = createTruncationAccumulator();
  }
  const accumulator = accumulatorRef.current;
  const [events, setEvents] = useState<TruncationEvent[]>(() => accumulator.snapshot());
  const [summary, setSummary] = useState<TruncationSummary>(() => accumulator.summary());

  const refresh = useCallback(() => {
    setEvents(accumulator.snapshot());
    setSummary(accumulator.summary());
  }, [accumulator]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    (async () => {
      try {
        const dispose = await agentOnPluginEvent((event: TruncationPluginEvent) => {
          accumulator.handle(event);
          refresh();
        });
        if (cancelled) {
          dispose();
          return;
        }
        unlisten = dispose;
      } catch {
         
         
      }
    })();
    return () => {
      cancelled = true;
      if (unlisten) unlisten();
    };
  }, [accumulator, refresh]);

  const clear = useCallback(() => {
    accumulator.clear();
    refresh();
  }, [accumulator, refresh]);

  return { events, summary, clear };
}