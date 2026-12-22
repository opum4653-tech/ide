/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import debounce from "lodash/debounce";

export type AutoSaveStatus = "idle" | "saving" | "saved";

export interface UseAutoSaveSettingOptions<T> {
  value: T;
  onSave: (next: T) => void | Promise<void>;
  delayMs?: number;
  shouldSave?: (next: T) => boolean;
}

export interface AutoSaveBinding<T> {
  value: T;
  status: AutoSaveStatus;
  onChange: (next: T) => void;
  onBlur: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  flush: () => Promise<void>;
}

/**
 * VS Code-style settings auto-save controller:
 * debounces edits during typing and flushes immediately on blur or Enter,
 * eliminating manual Save/Apply buttons.
 */
export function useAutoSaveSetting<T>({
  value: externalValue,
  onSave,
  delayMs = 500,
  shouldSave,
}: UseAutoSaveSettingOptions<T>): AutoSaveBinding<T> {
  const [draft, setDraft] = useState<T>(externalValue);
  const [status, setStatus] = useState<AutoSaveStatus>("idle");
  const dirtyRef = useRef(false);
  const inflightRef = useRef<Promise<void> | null>(null);
  const draftRef = useRef<T>(externalValue);
  const onSaveRef = useRef(onSave);
  const shouldSaveRef = useRef(shouldSave);
  onSaveRef.current = onSave;
  shouldSaveRef.current = shouldSave;

  useEffect(() => {
    if (!dirtyRef.current) {
      setDraft(externalValue);
      draftRef.current = externalValue;
    }
  }, [externalValue]);

  const flush = useCallback(async () => {
    if (!dirtyRef.current) {
      if (inflightRef.current) await inflightRef.current;
      return;
    }
    const candidate = draftRef.current;
    dirtyRef.current = false;
    if (shouldSaveRef.current && !shouldSaveRef.current(candidate)) {
      return;
    }
    setStatus("saving");
    const run = (async () => {
      try {
        await onSaveRef.current(candidate);
        setStatus("saved");
      } catch {
        setStatus("idle");
      }
    })();
    inflightRef.current = run;
    try {
      await run;
    } finally {
      if (inflightRef.current === run) inflightRef.current = null;
    }
  }, []);

  const debouncedFlush = useMemo(() => debounce(() => { void flush(); }, delayMs), [flush, delayMs]);

  useEffect(() => () => debouncedFlush.cancel(), [debouncedFlush]);

  const onChange = useCallback(
    (next: T) => {
      setDraft(next);
      draftRef.current = next;
      dirtyRef.current = true;
      debouncedFlush();
    },
    [debouncedFlush],
  );

  const onBlur = useCallback(() => {
    debouncedFlush.cancel();
    void flush();
  }, [debouncedFlush, flush]);

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      if (event.key === "Enter" && !event.shiftKey) {
        debouncedFlush.cancel();
        void flush();
      }
    },
    [debouncedFlush, flush],
  );

  useEffect(() => {
    return () => {
      debouncedFlush.cancel();
      if (dirtyRef.current) {
        const candidate = draftRef.current;
        dirtyRef.current = false;
        if (!shouldSaveRef.current || shouldSaveRef.current(candidate)) {
          void onSaveRef.current(candidate);
        }
      }
    };
  }, [debouncedFlush]);

  return { value: draft, status, onChange, onBlur, onKeyDown, flush };
}
