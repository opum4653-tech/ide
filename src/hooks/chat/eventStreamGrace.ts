/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useRef } from "react";

export const EVENT_STREAM_IDLE_GRACE_MS = 30_000;

export interface UseEventStreamGraceOptions {
   
  active: boolean;
   
  onExpire: (reason: "grace-expired") => void;
}

export interface EventStreamGraceHandle {
   
  recordActivity: () => void;
   
  startGrace: () => void;
   
  stopGrace: () => void;
}

export function useEventStreamGrace({
  active,
  onExpire,
}: UseEventStreamGraceOptions): EventStreamGraceHandle {
  const onExpireRef = useRef(onExpire);
  onExpireRef.current = onExpire;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const generationRef = useRef(0);
  const activeRef = useRef(active);
  activeRef.current = active;

  const stopGrace = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
     
    generationRef.current += 1;
  }, []);

  const startGrace = useCallback(() => {
    stopGrace();
    const myGen = generationRef.current;
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
       
      if (myGen !== generationRef.current) return;
      if (!activeRef.current) return;
      onExpireRef.current("grace-expired");
    }, EVENT_STREAM_IDLE_GRACE_MS);
  }, [stopGrace]);

  const recordActivity = useCallback(() => {
    if (timerRef.current === null) return;

    startGrace();
  }, [startGrace]);

  useEffect(() => {
    return () => {
      stopGrace();
    };
  }, [stopGrace]);

  useEffect(() => {
    if (!active) stopGrace();
  }, [active, stopGrace]);

  return { recordActivity, startGrace, stopGrace };
}
