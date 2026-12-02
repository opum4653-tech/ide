/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Editor } from "@tiptap/core";
import { useMemo, type ReactNode } from "react";
import { AlignCenter, AlignLeft, AlignRight, ListTodo } from "lucide-react";
import { useEditorTick } from "../lib/useEditorTick";
import {
  mergeToolbarActions,
  runToolbarAction,
  toolbarActionActive,
  toolbarActionDisabled,
  type EditorToolbarAction,
} from "../lib/toolbarActions";
import { ToolbarButton } from "./ToolbarButton";
import styles from "./EditorToolbar.module.css";

export interface EditorToolbarProps {
  editor: Editor | null;
   
  hidden?: string[];
   
  trailing?: ReactNode;
   
  tableSize?: { rows: number; cols: number };
   
  features?: { table?: boolean; mermaid?: boolean; math?: boolean; image?: boolean };

  actions?: readonly (EditorToolbarAction | undefined | null)[];
  className?: string;
}

export function EditorToolbar({
  editor,
  hidden = [],
  trailing,
  tableSize = { rows: 3, cols: 3 },
  features = { table: true, mermaid: true, math: true, image: false },
  actions,
  className,
}: EditorToolbarProps) {
   
  useEditorTick(editor);

  const hiddenKey = hidden.join("\u0000");
  const contributed = useMemo(
    () => mergeToolbarActions(actions, hidden),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [actions, hiddenKey],
  );

  if (!editor) return null;
  const disabled = !editor.isEditable;
  const show = (id: string) => !hidden.includes(id);

  return (
    <div
      className={[styles.toolbar, className].filter(Boolean).join(" ")}
      role="toolbar"
      aria-label="编辑器工具栏"
    >
      <div className={styles.group}>
        <ToolbarButton label="撤销" shortcut="mod+z" disabled={disabled || !editor.can().undo()} onClick={() => editor.chain().focus().undo().run()}>
          ↺
        </ToolbarButton>
        <ToolbarButton label="重做" shortcut="mod+shift+z" disabled={disabled || !editor.can().redo()} onClick={() => editor.chain().focus().redo().run()}>
          ↻
        </ToolbarButton>
      </div>

      <div className={styles.group}>
        {[1, 2, 3].map((level) =>
          show(`h${level}`) ? (
            <ToolbarButton
              key={level}
              label={`${level} 级标题`}
              active={editor.isActive("heading", { level })}
              disabled={disabled}
              onClick={() => editor.chain().focus().toggleHeading({ level: level as 1 | 2 | 3 }).run()}
            >
              {`H${level}`}
            </ToolbarButton>
          ) : null,
        )}
      </div>

      <div className={styles.group}>
        {show("bullet") ? (
          <ToolbarButton label="无序列表" active={editor.isActive("bulletList")} disabled={disabled} onClick={() => editor.chain().focus().toggleBulletList().run()}>
            •
          </ToolbarButton>
        ) : null}
        {show("ordered") ? (
          <ToolbarButton label="有序列表" active={editor.isActive("orderedList")} disabled={disabled} onClick={() => editor.chain().focus().toggleOrderedList().run()}>
            1.
          </ToolbarButton>
        ) : null}
        {show("task") ? (
          <ToolbarButton label="任务列表" active={editor.isActive("taskList")} disabled={disabled} onClick={() => editor.chain().focus().toggleTaskList().run()}>
            <ListTodo size={16} aria-hidden="true" />
          </ToolbarButton>
        ) : null}
        {show("quote") ? (
          <ToolbarButton label="引用" active={editor.isActive("blockquote")} disabled={disabled} onClick={() => editor.chain().focus().toggleBlockquote().run()}>
            ❝
          </ToolbarButton>
        ) : null}
        {show("codeBlock") ? (
          <ToolbarButton label="代码块" active={editor.isActive("codeBlock")} disabled={disabled} onClick={() => editor.chain().focus().toggleCodeBlock().run()}>
            {"{ }"}
          </ToolbarButton>
        ) : null}
      </div>

      <div className={styles.group}>
        {show("table") && features.table ? (
          <ToolbarButton
            label="插入表格"
            disabled={disabled}
            onClick={() => editor.chain().focus().insertTable({ ...tableSize, withHeaderRow: true }).run()}
          >
            ▦
          </ToolbarButton>
        ) : null}
        {show("mermaid") && features.mermaid ? (
          <ToolbarButton
            label="插入 Mermaid 图表"
            disabled={disabled}
            onClick={() => editor.chain().focus().setMermaidBlock().run()}
          >
            ◇
          </ToolbarButton>
        ) : null}
        {show("math") && features.math ? (
          <ToolbarButton
            label="插入公式"
            disabled={disabled}
            onClick={() => editor.chain().focus().insertContent({ type: "blockMath", attrs: { latex: "E = mc^2" } }).run()}
          >
            ∑
          </ToolbarButton>
        ) : null}
        {show("divider") ? (
          <ToolbarButton label="分隔线" disabled={disabled} onClick={() => editor.chain().focus().setHorizontalRule().run()}>
            ―
          </ToolbarButton>
        ) : null}
      </div>

      <div className={styles.group}>
        {show("align") ? (
          <>
            <ToolbarButton label="左对齐" active={editor.isActive({ textAlign: "left" })} disabled={disabled} onClick={() => editor.chain().focus().setTextAlign("left").run()}>
              <AlignLeft size={16} aria-hidden="true" />
            </ToolbarButton>
            <ToolbarButton label="居中" active={editor.isActive({ textAlign: "center" })} disabled={disabled} onClick={() => editor.chain().focus().setTextAlign("center").run()}>
              <AlignCenter size={16} aria-hidden="true" />
            </ToolbarButton>
            <ToolbarButton label="右对齐" active={editor.isActive({ textAlign: "right" })} disabled={disabled} onClick={() => editor.chain().focus().setTextAlign("right").run()}>
              <AlignRight size={16} aria-hidden="true" />
            </ToolbarButton>
          </>
        ) : null}
      </div>

      {contributed.length > 0 ? (
        <div className={styles.group} data-contributed="true">
          {contributed.map((action) => (
            <ToolbarButton
              key={action.id}
              label={action.label}
              shortcut={action.shortcut}
              active={toolbarActionActive(action, editor)}
              disabled={disabled || toolbarActionDisabled(action, editor)}
              onClick={() => runToolbarAction(action, editor)}
            >
              {action.icon ?? "\u25c6"}
            </ToolbarButton>
          ))}
        </div>
      ) : null}

      {trailing ? <div className={styles.trailing}>{trailing}</div> : null}
    </div>
  );
}
