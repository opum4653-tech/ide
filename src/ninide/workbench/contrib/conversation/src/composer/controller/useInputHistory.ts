/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, type KeyboardEvent as ReactKeyboardEvent, type MutableRefObject } from "react";
import { navigateHistory, type InputHistory } from "@ninide/ui-contract/input-history";
import { getCachedAgentRuntimeConfig } from "@ninide/ui-contract/pi-client";

export interface UseInputHistoryArgs {
   
  ref: { current: HTMLTextAreaElement | null };
   
  text: string;
  cursorPos: number;
   
  updateText: (next: string | ((prev: string) => string)) => void;
   
  slashVisible: boolean;
   
  histRef: MutableRefObject<InputHistory>;
  histCursorRef: MutableRefObject<number>;
  draftRef: MutableRefObject<string>;
}

export interface UseInputHistoryResult {
   
  onKeyDown: (e: ReactKeyboardEvent<HTMLTextAreaElement>) => void;
}

export function useInputHistory(
  args: UseInputHistoryArgs & { onSend: () => void },
): UseInputHistoryResult {
  const { ref, text, cursorPos, updateText, slashVisible, histRef, histCursorRef, draftRef, onSend } = args;

  const onKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
      const submitWithCtrlEnter = getCachedAgentRuntimeConfig().submitWithCtrlEnter;
      const shouldSubmit = submitWithCtrlEnter
        ? e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey
        : e.key === "Enter" && !e.shiftKey;
      if (shouldSubmit && !e.nativeEvent.isComposing) {
        if (slashVisible) return;
        e.preventDefault();
        onSend();
        return;
      }

      if (!slashVisible && !e.nativeEvent.isComposing) {
        const el = e.target as HTMLTextAreaElement;
        const atFirstLine = el.selectionStart === 0 || text.length === 0;
        const atLastLine = el.selectionStart === text.length;

        const navigating = histCursorRef.current < histRef.current.items.length;
        if (e.key === "ArrowUp" && (atFirstLine || navigating)) {
          if (histCursorRef.current === histRef.current.items.length) {
            draftRef.current = text;  
          }
          const r = navigateHistory(histRef.current, histCursorRef.current, "up", draftRef.current);
          if (r.text !== text) {
            e.preventDefault();
            histCursorRef.current = r.cursor;
            updateText(r.text);
            requestAnimationFrame(() => {
              const t = ref.current;
              if (t) t.selectionStart = t.selectionEnd = r.text.length;
            });
          }
        } else if (e.key === "ArrowDown" && (atLastLine || navigating)) {
          const r = navigateHistory(histRef.current, histCursorRef.current, "down", draftRef.current);
          if (r.cursor !== histCursorRef.current) {
            e.preventDefault();
            histCursorRef.current = r.cursor;
            updateText(r.text);
            requestAnimationFrame(() => {
              const t = ref.current;
              if (t) t.selectionStart = t.selectionEnd = r.text.length;
            });
          }
        }
      }
    },
    [slashVisible, text, updateText, ref, histRef, histCursorRef, draftRef, onSend],
  );

  return { onKeyDown };
}
