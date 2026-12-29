/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useLayoutEffect, useRef, type MutableRefObject, type Dispatch, type SetStateAction } from "react";

const COMPOSER_INPUT_MIN_HEIGHT = 44;
const COMPOSER_INPUT_MAX_HEIGHT = 180;

function syncTextareaHeight(
  el: HTMLElement,
  lastHeightRef: MutableRefObject<number | null>,
  inlineSingleLine = false,
): void {
  if (!(el instanceof HTMLTextAreaElement)) return;
  if (inlineSingleLine) {
    lastHeightRef.current = 28;
    el.style.height = "28px";
    el.style.overflowY = "hidden";
    return;
  }
  const prevOverflow = el.style.overflowY;
  el.style.height = "0px";
  const measured = el.scrollHeight;
  const clamped = Math.max(COMPOSER_INPUT_MIN_HEIGHT, Math.min(measured, COMPOSER_INPUT_MAX_HEIGHT));
  const nextOverflow = measured > COMPOSER_INPUT_MAX_HEIGHT ? "auto" : "hidden";
  if (lastHeightRef.current !== clamped) {
    lastHeightRef.current = clamped;
  }
  el.style.height = `${clamped}px`;
  if (prevOverflow !== nextOverflow) {
    el.style.overflowY = nextOverflow;
  }
}

export interface UseExtensionTextArgs {
  ref: MutableRefObject<HTMLElement | null>;
  text: string;
  setText: Dispatch<SetStateAction<string>>;
  setCursorPos: (n: number) => void;
   
  initialText?: string;
  onInitialTextConsumed?: () => void;
   
  extensionText?: string;
  extensionTextNonce?: number;
   
  externalText?: string;
  externalTextNonce?: number;
   
  draft?: string;
  draftKey?: string | number;
  inlineSingleLine?: boolean;
  updateText: (next: string | ((prev: string) => string)) => void;
}

export function useExtensionText(args: UseExtensionTextArgs): void {
  const {
    ref,
    text,
    setText,
    setCursorPos,
    initialText,
    onInitialTextConsumed,
    extensionText,
    extensionTextNonce,
    externalText,
    externalTextNonce,
    draft,
    draftKey,
    inlineSingleLine = false,
    updateText,
  } = args;

  const lastHeightRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    syncTextareaHeight(el, lastHeightRef, inlineSingleLine);
  }, [ref, text, inlineSingleLine]);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let lastWidth = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth !== lastWidth) {
        lastWidth = el.clientWidth;
        syncTextareaHeight(el, lastHeightRef);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);

  useEffect(() => {
    if (extensionTextNonce === undefined) return;
    updateText(extensionText ?? "");
    setCursorPos((extensionText ?? "").length);
    requestAnimationFrame(() => {
      const el = ref.current;
      if (!el) return;
      el.focus();
      if (el instanceof HTMLTextAreaElement) {
        el.selectionStart = el.selectionEnd = el.value.length;
      }
    });
     
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [extensionTextNonce]);

  useEffect(() => {
    if (initialText !== undefined && initialText !== null) {
      updateText(initialText);
      setCursorPos(initialText.length);
      onInitialTextConsumed?.();
      requestAnimationFrame(() => ref.current?.focus());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialText]);

  useEffect(() => {
    if (externalTextNonce === undefined) return;
    const next = externalText ?? "";
    updateText(next);
    setCursorPos(next.length);
    requestAnimationFrame(() => {
      const el = ref.current;
      if (!el) return;
      el.focus();
      if (el instanceof HTMLTextAreaElement) {
        el.selectionStart = el.selectionEnd = next.length;
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalTextNonce]);

  useEffect(() => {
    const onInsertComposer = (event: Event) => {
      const detail = (event as CustomEvent<{ text?: string; append?: boolean }>).detail;
      if (!detail?.text) return;
      const incoming = detail.text;
      updateText((prev) => {
        if (detail.append && prev.trim()) {
          return `${prev.trimEnd()}\n\n${incoming}`;
        }
        return incoming;
      });
      requestAnimationFrame(() => {
        const el = ref.current;
        if (!el || (el instanceof HTMLTextAreaElement && el.disabled)) return;
        el.focus();
        if (el instanceof HTMLTextAreaElement) {
          const len = el.value.length;
          el.selectionStart = el.selectionEnd = len;
          setCursorPos(len);
        }
      });
    };
    window.addEventListener("app:insert-composer-text", onInsertComposer);
    return () => window.removeEventListener("app:insert-composer-text", onInsertComposer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (draftKey === undefined) return;
    const next = draft ?? "";
    setText(next);
    setCursorPos(next.length);
    requestAnimationFrame(() => {
      const el = ref.current;
      if (!el || (el instanceof HTMLTextAreaElement && el.disabled)) return;
      el.focus();
      if (el instanceof HTMLTextAreaElement) {
        el.selectionStart = el.selectionEnd = next.length;
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey]);
}
