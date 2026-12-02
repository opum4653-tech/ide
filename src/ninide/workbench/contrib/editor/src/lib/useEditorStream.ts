/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useRef, useState } from "react";
import type { Editor } from "@tiptap/core";
import { MarkdownStreamBuffer, markdownToHtml } from "./markdownBridge";

export interface UseEditorStreamOptions {
   
  format?: "markdown" | "html" | "text";
   
  onFinish?: (fullText: string) => void;
}

export interface EditorStream {
   
  append(chunk: string): void;
   
  finish(): void;
   
  reset(initial?: string): void;
   
  streaming: boolean;
   
  value(): string;
}

export function useEditorStream(
  editor: Editor | null,
  options: UseEditorStreamOptions = {},
): EditorStream {
  const { format = "markdown", onFinish } = options;
  const bufferRef = useRef(new MarkdownStreamBuffer());
  const [streaming, setStreaming] = useState(false);

  const append = useCallback(
    (chunk: string) => {
      if (chunk.length === 0) return;
      const full = bufferRef.current.append(chunk);
      setStreaming(true);
      if (!editor || editor.isDestroyed) return;
       
      editor.commands.insertContent({ type: "text", text: chunk });
      void full;
    },
    [editor],
  );

  const finish = useCallback(() => {
    const full = bufferRef.current.value();
    setStreaming(false);
    if (editor && !editor.isDestroyed && format !== "text") {
      const html = format === "html" ? full : markdownToHtml(full);
      editor.commands.setContent(html, { emitUpdate: false });
    }
    onFinish?.(full);
  }, [editor, format, onFinish]);

  const reset = useCallback(
    (initial = "") => {
      bufferRef.current.reset(initial);
      setStreaming(false);
      if (editor && !editor.isDestroyed) {
        editor.commands.setContent(
          initial.length > 0 ? markdownToHtml(initial) : "",
          { emitUpdate: false },
        );
      }
    },
    [editor],
  );

  return {
    append,
    finish,
    reset,
    streaming,
    value: () => bufferRef.current.value(),
  };
}
