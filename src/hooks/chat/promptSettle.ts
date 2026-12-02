/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef } from "react";

export const PROMPT_SETTLE_INITIAL_DELAY_MS = 800;
export const PROMPT_SETTLE_POLL_MS = 600;
export const PROMPT_SETTLE_MAX_MS = 20_000;

export interface PromptSettleOptions {
   
  active: boolean;
   
  readAgentState: () => { isStreaming?: boolean; isPromptRunning?: boolean; isBashRunning?: boolean };
   
  onComplete: (settled: { reason: "agent-streaming" | "timeout" }) => void;
}

export function usePromptSettle({
  active,
  readAgentState,
  onComplete,
}: PromptSettleOptions): void {
  const onCompleteRef = useRef(onComplete);
  const readAgentStateRef = useRef(readAgentState);
  onCompleteRef.current = onComplete;
  readAgentStateRef.current = readAgentState;

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let initialTimer: ReturnType<typeof setTimeout> | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    const startedAt = Date.now();

    const tick = () => {
      if (cancelled) return;
      const state = readAgentStateRef.current();
      if (state.isStreaming || state.isPromptRunning || state.isBashRunning) {
        onCompleteRef.current({ reason: "agent-streaming" });
        cleanup();
        return;
      }
      if (Date.now() - startedAt >= PROMPT_SETTLE_MAX_MS) {
        onCompleteRef.current({ reason: "timeout" });
        cleanup();
        return;
      }
    };

    const cleanup = () => {
      if (initialTimer) clearTimeout(initialTimer);
      if (pollTimer) clearInterval(pollTimer);
      initialTimer = null;
      pollTimer = null;
    };

    initialTimer = setTimeout(() => {

      tick();
      pollTimer = setInterval(tick, PROMPT_SETTLE_POLL_MS);
    }, PROMPT_SETTLE_INITIAL_DELAY_MS);

    return () => {
      cancelled = true;
      cleanup();
    };
  }, [active]);
}
