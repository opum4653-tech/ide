/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useState } from "react";
import { Modal } from "@ninide/ui-primitives";
import { TiptapEditor } from "./TiptapEditor";
import { htmlToMarkdown } from "../lib/markdownBridge";

export interface DraftEditorProps {
  open: boolean;
  onClose?: () => void;
   
  onApply?: (markdown: string) => void;
   
  onCopy?: (markdown: string) => void;
   
  initialMarkdown?: string;
   
  title?: string;
}

export function DraftEditor({
  open,
  onClose,
  onApply,
  onCopy,
  initialMarkdown = "",
  title = "新草稿",
}: DraftEditorProps) {
  const [html, setHtml] = useState<string>("");

  useEffect(() => {
    if (!open) {
      setHtml("");
      return;
    }
    if (!initialMarkdown) {
      setHtml("<p></p>");
      return;
    }
     
    let cancelled = false;
    void import("../lib/markdownBridge").then(({ markdownToHtml }) => {
      if (cancelled) return;
      setHtml(markdownToHtml(initialMarkdown));
    });
    return () => {
      cancelled = true;
    };
  }, [open, initialMarkdown]);

  const handleApply = useCallback(() => {
    if (!onApply) return;
    onApply(htmlToMarkdown(html));
  }, [html, onApply]);

  const handleCopy = useCallback(() => {
    if (!onCopy) return;
    onCopy(htmlToMarkdown(html));
  }, [html, onCopy]);

  const footer = (
    <>
      <button
        type="button"
        data-testid="draft-editor-cancel"
        onClick={onClose}
        style={{ padding: "6px 12px" }}
      >
        取消
      </button>
      {onCopy ? (
        <button
          type="button"
          data-testid="draft-editor-copy"
          onClick={handleCopy}
          style={{ padding: "6px 12px" }}
        >
          复制 markdown
        </button>
      ) : null}
      {onApply ? (
        <button
          type="button"
          data-testid="draft-editor-apply"
          onClick={handleApply}
          style={{ padding: "6px 12px", fontWeight: 600 }}
        >
          应用到会话
        </button>
      ) : null}
    </>
  );

  return (
    <Modal open={open} onClose={onClose} title={title} footer={footer}>
      <div
        data-testid="draft-editor-body"
        style={{ minHeight: 360, maxHeight: "60vh", overflow: "auto" }}
      >
        {open ? (
          <TiptapEditor
            value={html}
            format="html"
            editable
            placeholder="在这里撰写草稿…输入 / 调出命令"
            onChange={(next) => setHtml(next)}
          />
        ) : null}
      </div>
    </Modal>
  );
}
