/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useState } from "react";
import { localize } from "@ninide/nls";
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
  title = localize("editor.draft.defaultTitle", "New Draft"),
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
        {localize("common.cancel", "Cancel")}
      </button>
      {onCopy ? (
        <button
          type="button"
          data-testid="draft-editor-copy"
          onClick={handleCopy}
          style={{ padding: "6px 12px" }}
        >
          {localize("editor.draft.copyMarkdown", "Copy Markdown")}
        </button>
      ) : null}
      {onApply ? (
        <button
          type="button"
          data-testid="draft-editor-apply"
          onClick={handleApply}
          style={{ padding: "6px 12px", fontWeight: 600 }}
        >
          {localize("editor.draft.applyToChat", "Apply to Conversation")}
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
            placeholder={localize("editor.draft.placeholder", "Write your draft here… type / for commands")}
            onChange={(next) => setHtml(next)}
          />
        ) : null}
      </div>
    </Modal>
  );
}
