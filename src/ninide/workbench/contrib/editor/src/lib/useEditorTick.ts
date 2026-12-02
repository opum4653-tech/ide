/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import type { Editor } from "@tiptap/core";

export function useEditorTick(editor: Editor | null): number {
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!editor) return;
    const bump = () => setTick((value) => value + 1);
    editor.on("transaction", bump);
    editor.on("selectionUpdate", bump);
    editor.on("focus", bump);
    editor.on("blur", bump);
    return () => {
      editor.off("transaction", bump);
      editor.off("selectionUpdate", bump);
      editor.off("focus", bump);
      editor.off("blur", bump);
    };
  }, [editor]);

  return tick;
}

export function hasTextSelection(editor: Editor | null): boolean {
  if (!editor) return false;
  const { from, to } = editor.state.selection;
  return from !== to;
}

export function isCurrentBlockEmpty(editor: Editor | null): boolean {
  if (!editor) return false;
  const { $from } = editor.state.selection;
  return $from.parent.content.size === 0;
}
