/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Editor } from "@tiptap/core";
import { useMemo, type ReactNode } from "react";
import { localize } from "@ninide/nls";
import { EditorPopup } from "./EditorPopup";
import { ToolbarButton } from "./ToolbarButton";
import { isCurrentBlockEmpty, useEditorTick } from "../lib/useEditorTick";
import type { RectLike } from "../lib/suggestionPopup";

export interface FloatingToolbarProps {
  editor: Editor | null;
  extra?: ReactNode;
  disabled?: boolean;
  features?: { table?: boolean; mermaid?: boolean; math?: boolean };
  tableSize?: { rows: number; cols: number };
   
  onInsertImage?: () => void;
}

export function emptyBlockRect(editor: Editor | null): RectLike | null {
  if (!editor) return null;
  try {
    const { from } = editor.state.selection;
    return editor.view.coordsAtPos(from);
  } catch {
    return null;
  }
}

export function FloatingToolbar({
  editor,
  extra,
  disabled,
  features = { table: true, mermaid: true, math: true },
  tableSize = { rows: 3, cols: 3 },
  onInsertImage,
}: FloatingToolbarProps) {
  const tick = useEditorTick(editor);
  const rect = useMemo(() => emptyBlockRect(editor), [editor, tick]);

  const visible =
    !disabled &&
    Boolean(editor) &&
    Boolean(editor?.isEditable) &&
    Boolean(editor?.isFocused) &&
    isCurrentBlockEmpty(editor);

  if (!visible || !editor) return null;

  return (
    <EditorPopup
      visible
      rect={rect}
      role="menu"
      ariaLabel={localize("editor.floating.ariaLabel", "Insert content")}
      className="ob-editor-floating"
    >
      {features.table ? (
        <ToolbarButton
          label={localize("editor.floating.table", "Table")}
          onClick={() => editor.chain().focus().insertTable({ ...tableSize, withHeaderRow: true }).run()}
        >
          ▦
        </ToolbarButton>
      ) : null}
      {features.mermaid ? (
        <ToolbarButton
          label={localize("editor.floating.mermaid", "Mermaid Diagram")}
          onClick={() => editor.chain().focus().setMermaidBlock().run()}
        >
          ◇
        </ToolbarButton>
      ) : null}
      {features.math ? (
        <ToolbarButton
          label={localize("editor.floating.math", "Formula")}
          onClick={() => editor.chain().focus().insertContent({ type: "blockMath", attrs: { latex: "E = mc^2" } }).run()}
        >
          ∑
        </ToolbarButton>
      ) : null}
      <ToolbarButton label={localize("editor.floating.codeBlock", "Code Block")} onClick={() => editor.chain().focus().toggleCodeBlock().run()}>
        {"{ }"}
      </ToolbarButton>
      <ToolbarButton label={localize("editor.floating.quote", "Quote")} onClick={() => editor.chain().focus().toggleBlockquote().run()}>
        ❝
      </ToolbarButton>
      {onInsertImage ? (
        <ToolbarButton label={localize("editor.floating.image", "Image")} onClick={onInsertImage}>
          ▣
        </ToolbarButton>
      ) : null}
      {extra}
    </EditorPopup>
  );
}
