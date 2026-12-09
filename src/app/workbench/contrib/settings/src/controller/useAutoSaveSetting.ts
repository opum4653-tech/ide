/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";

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
  const draftRef = useRef<T>(externalValue);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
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

  const clearPendingTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const flush = useCallback(async () => {
    clearPendingTimer();
    if (!dirtyRef.current) return;
    const candidate = draftRef.current;
    dirtyRef.current = false;
    if (shouldSaveRef.current && !shouldSaveRef.current(candidate)) {
      return;
    }
    setStatus("saving");
    try {
      await onSaveRef.current(candidate);
      setStatus("saved");
    } catch {
      setStatus("idle");
    }
  }, [clearPendingTimer]);

  const onChange = useCallback(
    (next: T) => {
      setDraft(next);
      draftRef.current = next;
      dirtyRef.current = true;
      clearPendingTimer();
      timerRef.current = setTimeout(() => {
        void flush();
      }, delayMs);
    },
    [clearPendingTimer, delayMs, flush],
  );

  const onBlur = useCallback(() => {
    void flush();
  }, [flush]);

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      if (event.key === "Enter" && !event.shiftKey) {
        void flush();
      }
    },
    [flush],
  );

  useEffect(() => {
    return () => {
      clearPendingTimer();
      if (dirtyRef.current) {
        const candidate = draftRef.current;
        dirtyRef.current = false;
        if (!shouldSaveRef.current || shouldSaveRef.current(candidate)) {
          void onSaveRef.current(candidate);
        }
      }
    };
  }, [clearPendingTimer]);

  return { value: draft, status, onChange, onBlur, onKeyDown };
}
