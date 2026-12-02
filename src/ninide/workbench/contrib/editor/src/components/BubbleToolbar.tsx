/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Editor } from "@tiptap/core";
import { useMemo, type ReactNode } from "react";
import { localize } from "@ninide/nls";
import { Link2 } from "lucide-react";
import { EditorPopup } from "./EditorPopup";
import { ToolbarButton } from "./ToolbarButton";
import { hasTextSelection, useEditorTick } from "../lib/useEditorTick";
import type { RectLike } from "../lib/suggestionPopup";

export interface BubbleToolbarProps {
  editor: Editor | null;
   
  extra?: ReactNode;
   
  disabled?: boolean;
   
  onRequestLink?: (currentHref: string | null) => string | null | Promise<string | null>;
}

export function selectionRect(editor: Editor | null): RectLike | null {
  if (!editor) return null;
  const { from, to } = editor.state.selection;
  try {
    const start = editor.view.coordsAtPos(from);
    const end = editor.view.coordsAtPos(to);
    return {
      top: Math.min(start.top, end.top),
      bottom: Math.max(start.bottom, end.bottom),
      left: Math.min(start.left, end.left),
      right: Math.max(start.right, end.right),
    };
  } catch {
    return null;
  }
}

export function BubbleToolbar({ editor, extra, disabled, onRequestLink }: BubbleToolbarProps) {
  const tick = useEditorTick(editor);
   
  const rect = useMemo(() => selectionRect(editor), [editor, tick]);

  const visible =
    !disabled &&
    Boolean(editor) &&
    Boolean(editor?.isEditable) &&
    Boolean(editor?.isFocused) &&
    hasTextSelection(editor) &&
    !editor?.isActive("codeBlock") &&
    !editor?.isActive("mermaidBlock");

  if (!visible || !editor) return null;

  const handleLink = async () => {
    const current = (editor.getAttributes("link").href as string | undefined) ?? null;
    const next = onRequestLink
      ? await onRequestLink(current)
      : typeof window !== "undefined" && typeof window.prompt === "function"
        ? window.prompt(localize("editor.bubble.linkPrompt", "Link URL"), current ?? "https://")
        : null;
    if (next === null || next === undefined) return;
    if (next.trim().length === 0) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      return;
    }
    editor.chain().focus().extendMarkRange("link").setLink({ href: next.trim() }).run();
  };

  return (
    <EditorPopup visible rect={rect} ariaLabel={localize("editor.bubble.ariaLabel", "Inline formatting")}>
      <ToolbarButton label={localize("editor.bubble.bold", "Bold")} shortcut="mod+b" active={editor.isActive("bold")} onClick={() => editor.chain().focus().toggleBold().run()}>
        B
      </ToolbarButton>
      <ToolbarButton label={localize("editor.bubble.italic", "Italic")} shortcut="mod+i" active={editor.isActive("italic")} onClick={() => editor.chain().focus().toggleItalic().run()}>
        I
      </ToolbarButton>
      <ToolbarButton label={localize("editor.bubble.underline", "Underline")} shortcut="mod+u" active={editor.isActive("underline")} onClick={() => editor.chain().focus().toggleUnderline().run()}>
        U
      </ToolbarButton>
      <ToolbarButton label={localize("editor.bubble.strikethrough", "Strikethrough")} active={editor.isActive("strike")} onClick={() => editor.chain().focus().toggleStrike().run()}>
        S
      </ToolbarButton>
      <ToolbarButton label={localize("editor.bubble.inlineCode", "Inline Code")} shortcut="mod+e" active={editor.isActive("code")} onClick={() => editor.chain().focus().toggleCode().run()}>
        {"<>"}
      </ToolbarButton>
      <ToolbarButton label={localize("editor.bubble.highlight", "Highlight")} active={editor.isActive("highlight")} onClick={() => editor.chain().focus().toggleHighlight().run()}>
        ▨
      </ToolbarButton>
      <ToolbarButton label={localize("editor.bubble.link", "Link")} shortcut="mod+k" active={editor.isActive("link")} onClick={() => void handleLink()}>
        <Link2 size={16} aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton
        label={localize("editor.bubble.clearFormat", "Clear formatting")}
        onClick={() => editor.chain().focus().unsetAllMarks().clearNodes().run()}
      >
        ⌫
      </ToolbarButton>
      {extra}
    </EditorPopup>
  );
}
