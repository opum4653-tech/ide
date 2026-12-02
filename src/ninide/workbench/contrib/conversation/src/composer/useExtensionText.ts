/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, type MutableRefObject, type Dispatch, type SetStateAction } from "react";

export interface UseExtensionTextArgs {
  ref: MutableRefObject<HTMLTextAreaElement | null>;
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
    updateText,
  } = args;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 320) + "px";
  }, [text]);

  useEffect(() => {
    if (extensionTextNonce === undefined) return;
    updateText(extensionText ?? "");
    setCursorPos((extensionText ?? "").length);
    requestAnimationFrame(() => {
      const el = ref.current;
      if (!el) return;
      el.focus();
      el.selectionStart = el.selectionEnd = el.value.length;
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
      el.selectionStart = el.selectionEnd = next.length;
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
        if (!el || el.disabled) return;
        el.focus();
        const len = el.value.length;
        el.selectionStart = el.selectionEnd = len;
        setCursorPos(len);
      });
    };
    window.addEventListener("ninide:insert-composer-text", onInsertComposer);
    return () => window.removeEventListener("ninide:insert-composer-text", onInsertComposer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (draftKey === undefined) return;
    const next = draft ?? "";
    setText(next);
    setCursorPos(next.length);
    requestAnimationFrame(() => {
      const el = ref.current;
      if (!el || el.disabled) return;
      el.focus();
      el.selectionStart = el.selectionEnd = next.length;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey]);
}
