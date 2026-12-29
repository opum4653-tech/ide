/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useState } from "react";
import { X } from "lucide-react";
import { ModalShell } from "@app/dialogs";
import { localize } from "@app/nls";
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
        className="draft-editor__btn"
      >
        {localize("common.cancel", "Cancel")}
      </button>
      {onCopy ? (
        <button
          type="button"
          data-testid="draft-editor-copy"
          onClick={handleCopy}
          className="draft-editor__btn"
        >
          {localize("editor.draft.copyMarkdown", "Copy Markdown")}
        </button>
      ) : null}
      {onApply ? (
        <button
          type="button"
          data-testid="draft-editor-apply"
          onClick={handleApply}
          className="draft-editor__btn--primary"
        >
          {localize("editor.draft.applyToChat", "Apply to Conversation")}
        </button>
      ) : null}
    </>
  );

  return (
    <ModalShell open={open} onClose={() => onClose?.()} size="lg" ariaLabel={title}>
      <div className="request-modal__head">
        <div className="request-modal__identity">
          <h2 className="request-modal__title">{title}</h2>
        </div>
        <button
          type="button"
          className="request-modal__close"
          onClick={onClose}
          aria-label={localize("common.close", "Close")}
        >
          <X size={14} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
      <div data-testid="draft-editor-body" className="request-modal__body draft-editor__body">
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
      <div className="request-modal__footer">
        <div className="request-modal__actions">{footer}</div>
      </div>
    </ModalShell>
  );
}
