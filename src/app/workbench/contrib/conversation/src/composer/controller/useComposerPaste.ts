/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, type ClipboardEvent, type RefObject } from "react";
import type { ImageAttachment } from "./types";
import { readImageFile } from "./sendPayload";

const FILE_TYPE_RE =
  /^(application\/pdf|text\/(plain|markdown|csv|html|xml)|application\/(json|xml|yaml)|application\/vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet|presentationml\.presentation))$/i;
const LONG_PASTE_CHAR_THRESHOLD = 1500;
const LONG_PASTE_LINE_THRESHOLD = 25;

function isLongTextPaste(text: string): boolean {
  if (text.length >= LONG_PASTE_CHAR_THRESHOLD) return true;
  let lines = 1;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      lines++;
      if (lines >= LONG_PASTE_LINE_THRESHOLD) return true;
    }
  }
  return false;
}

type PasteArgs = {
   
  ref: RefObject<HTMLTextAreaElement>;
   
  text: string;
   
  setImages: (updater: (prev: ImageAttachment[]) => ImageAttachment[]) => void;

  updateText: (next: string | ((prev: string) => string)) => void;
   
  setCursorPos: (pos: number) => void;
   
  onToast?: (msg: string) => void;
   
  electronApi?: { clipboard?: { readText?: () => Promise<string> } };
};

export function useComposerPaste({
  ref,
  text,
  setImages,
  updateText,
  setCursorPos,
  onToast,
  electronApi,
}: PasteArgs) {
  return useCallback(
    (e: ClipboardEvent<HTMLTextAreaElement>) => {
      const fileItem = Array.from(e.clipboardData.items ?? []).find(
        (it) =>
          it.kind === "file" &&
          (it.type.startsWith("image/") || FILE_TYPE_RE.test(it.type)),
      );
      if (fileItem) {
        e.preventDefault();
        const file = fileItem.getAsFile();
        if (!file) return;
        void readImageFile(file, onToast).then((att) => {
          if (!att) return;
          setImages((prev) => [...prev, att]);
        });
        return;
      }
      const eventText = e.clipboardData.getData("text/plain");
      const el = e.currentTarget;
      const start = el.selectionStart ?? text.length;
      const end = el.selectionEnd ?? text.length;
      e.preventDefault();
      const insert = (pasted: string) => {
        if (pasted.length === 0) return;

        if (isLongTextPaste(pasted)) {
          const txtFile = new File([pasted], "pasted-text.txt", { type: "text/plain" });
          void readImageFile(txtFile, onToast).then((att) => {
            if (att) setImages((prev) => [...prev, att]);
          });
          return;
        }

        updateText((prev) => prev.slice(0, start) + pasted + prev.slice(end));
        const caret = start + pasted.length;
        setCursorPos(caret);
        requestAnimationFrame(() => {
          if (ref.current) {
            ref.current.focus();
            ref.current.selectionStart = ref.current.selectionEnd = caret;
          }
        });
      };
      const nativeReadText = electronApi?.clipboard?.readText;
      if (typeof nativeReadText !== "function") {
        insert(eventText);
        return;
      }
      void nativeReadText()
        .then((nativeText) => insert(nativeText || eventText))
        .catch(() => insert(eventText));
    },
    [ref, text, setImages, updateText, setCursorPos, onToast, electronApi],
  );
}
