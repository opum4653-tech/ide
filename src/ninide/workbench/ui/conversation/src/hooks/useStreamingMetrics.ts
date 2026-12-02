/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState } from "react";
import {
  estimateTokens,
  estimateUpdatedTokens,
} from "../lib/streamingMetrics";

const TICK_INTERVAL_MS = 300;

export interface UseStreamingMetricsInput {
   
  text: string;
   
  isStreaming: boolean;
}

export interface UseStreamingMetricsResult {
   
  estimatedTokens: number;
   
  tps: number | null;
}

export function useStreamingMetrics({
  text,
  isStreaming,
}: UseStreamingMetricsInput): UseStreamingMetricsResult {
  const [tick, setTick] = useState(0);
  const streamStartMsRef = useRef<number | null>(null);
  const lastTextRef = useRef<string>("");
  const lastTokensRef = useRef<number>(0);

  useEffect(() => {
    if (!isStreaming) {
      streamStartMsRef.current = null;
      return;
    }
    const handle = window.setInterval(() => {
      setTick((n) => n + 1);
    }, TICK_INTERVAL_MS);
    return () => window.clearInterval(handle);
  }, [isStreaming]);

  if (!isStreaming && tick === 0) {
    return { estimatedTokens: estimateTokens(text), tps: null };
  }

  const now = Date.now();
  if (streamStartMsRef.current === null && isStreaming) {
    streamStartMsRef.current = now;
  }

  const lastText = lastTextRef.current;
  const updatedTokens = estimateUpdatedTokens(
    { text: lastText, tokens: lastTokensRef.current },
    text,
  );
  lastTextRef.current = text;
  lastTokensRef.current = updatedTokens;

  let tps: number | null = null;
  if (streamStartMsRef.current !== null) {
    const elapsedMs = now - streamStartMsRef.current;
    if (elapsedMs > 0) {
      tps = (updatedTokens / elapsedMs) * 1000;
    }
  }

  void tick;

  return { estimatedTokens: Math.round(updatedTokens), tps };
}
