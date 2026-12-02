/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState } from "react";
import Pencil from "lucide-react/dist/esm/icons/pencil";
import Clock3 from "lucide-react/dist/esm/icons/clock-3";
import { TooltipButton } from "../components/TooltipButton";
import { FilePreview } from "@ninide/ui-workbench";
import type { ChatMessage } from "@ninide/ui-state/session-store";
import { formatRelativeTime } from "@/lib/ui/duration";
import { CopyIconButton } from "./CopyIconButton";

function toPreviewDataUrl(mediaType: string, data: string): string {
  if (data.startsWith("data:")) return data;
  return `data:${mediaType || "application/octet-stream"};base64,${data}`;
}

type RevisionPagerInfo =
  | { current: number; total: number }
  | null;

export function UserBubble({
  message,
  userDisplayedText,
  fileParts,
  revisionPager,
  onStepRevision,
  onEditResend,
  onInlineResend,
  onToast,
  copyText,
}: {
  message: ChatMessage;
  userDisplayedText: string;
  fileParts: Array<{ name: string; mediaType: string; data: string }>;
  revisionPager: RevisionPagerInfo;
  onStepRevision?: (messageId: string, direction: -1 | 1) => void;
  onEditResend?: (text: string) => void;
  onInlineResend?: (messageId: string, text: string) => void;
  onToast?: (msg: string) => void;
  copyText: (text: string, label: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(userDisplayedText);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!editing) setDraft(userDisplayedText);
  }, [userDisplayedText, editing]);

  useEffect(() => {
    if (!editing) return;
    const ta = textareaRef.current;
    if (!ta) return;
    ta.focus();
     
    const len = ta.value.length;
    ta.setSelectionRange(len, len);
     
    const lines = ta.value.split("\n").length;
    ta.rows = Math.min(12, Math.max(3, lines));
  }, [editing]);

  const startEdit = () => {
    if (!onInlineResend) return;
    setDraft(userDisplayedText);
    setEditing(true);
  };

  const cancelEdit = () => {
    setDraft(userDisplayedText);
    setEditing(false);
  };

  const submit = () => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    if (trimmed === userDisplayedText.trim()) {

      setEditing(false);
      return;
    }
    onInlineResend?.(message.id, trimmed);
    setEditing(false);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      cancelEdit();
    } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      submit();
    }
  };

  return (
    <div className="msg msg--user">
      <div>
        {null}
        {fileParts.map((p, i) => (
          <FilePreview
            key={`f-${i}`}
            filename={p.name || "attachment"}
            content={toPreviewDataUrl(p.mediaType, p.data)}
          />
        ))}
        {editing ? (
          <div className="msg__edit" data-testid="user-bubble-edit">
            <textarea
              ref={textareaRef}
              className="msg__edit-input selectable"
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                const lines = e.target.value.split("\n").length;
                e.target.rows = Math.min(12, Math.max(3, lines));
              }}
              onKeyDown={onKeyDown}
              rows={Math.min(12, Math.max(3, draft.split("\n").length))}
              aria-label="Edit message"
              spellCheck={false}
              autoCorrect="off"
              autoCapitalize="off"
              data-testid="user-bubble-edit-input"
            />
            <div className="msg__edit-actions">
              <span className="msg__edit-hint">Esc to cancel · ⌘/Ctrl+Enter to send</span>
              <TooltipButton
                className="msg__action-btn"
                tooltip="Cancel (Esc)"
                onClick={cancelEdit}
                aria-label="Cancel editing"
              >
                <span style={{ fontSize: 11, padding: "0 4px" }}>Cancel</span>
              </TooltipButton>
              <TooltipButton
                className="msg__action-btn msg__action-btn--primary"
                tooltip="Resend (⌘/Ctrl+Enter)"
                onClick={submit}
                disabled={!draft.trim() || draft.trim() === userDisplayedText.trim()}
                data-testid="user-bubble-edit-submit"
                aria-label="Send edited message"
                variant="primary"
              >
                <span style={{ fontSize: 11, padding: "0 4px" }}>Send</span>
              </TooltipButton>
            </div>
          </div>
        ) : (
          <div
            className="msg__bubble msg__bubble--editable"
            onDoubleClick={startEdit}
            title={onInlineResend ? "Double-click to edit" : undefined}
            data-testid="user-bubble-display"
          >
            <span className="msg__bubble-text" key={`r-${revisionPager?.current ?? 0}`}>
              {userDisplayedText}
            </span>
          </div>
        )}
        {null}
        {revisionPager && onStepRevision ? (
          <div
            className="msg__revision-pager"
            role="group"
            aria-label={`Revision ${revisionPager.current} of ${revisionPager.total}`}
          >
            <button
              type="button"
              className="msg__revision-btn"
              onClick={() => onStepRevision(message.id, -1)}
              disabled={revisionPager.current <= 1}
              title="Previous revision"
              aria-label="Previous revision"
            >
              ‹
            </button>
            <span className="msg__revision-label">
              {revisionPager.current} / {revisionPager.total}
            </span>
            <button
              type="button"
              className="msg__revision-btn"
              onClick={() => onStepRevision(message.id, 1)}
              disabled={revisionPager.current >= revisionPager.total}
              title="Next revision"
              aria-label="Next revision"
            >
              ›
            </button>
          </div>
        ) : null}
        {null}
        {!editing && (
          <div className="msg__actions">
            <CopyIconButton
              tooltip="Copy"
              copiedTooltip="Copied"
              onCopy={() => copyText(userDisplayedText, "Copied")}
            />
            {onInlineResend && (
              <TooltipButton
                className="msg__action-btn"
                tooltip="Edit (or double-click the message)"
                onClick={startEdit}
                data-testid="user-bubble-edit-btn"
                aria-label="Edit message"
              >
                <Pencil size={14} strokeWidth={1.75} />
              </TooltipButton>
            )}
            {onEditResend && !onInlineResend && (
              <TooltipButton
                className="msg__action-btn"
                tooltip="Edit and resend"
                onClick={() => onEditResend(userDisplayedText)}
                aria-label="Edit and resend"
              >
                <Pencil size={14} strokeWidth={1.75} />
              </TooltipButton>
            )}
          </div>
        )}
        {null}
        {typeof message.createdAt === "number" && (
          <div className="msg__meta msg__meta--user" aria-label={formatRelativeTime(Date.now() - message.createdAt)}>
            <span className="msg__meta-icon" aria-hidden="true">
              <Clock3 size={10} strokeWidth={1.75} />
            </span>
            <span className="msg__meta-time">{formatRelativeTime(Date.now() - message.createdAt)}</span>
          </div>
        )}
      </div>
    </div>
  );
}
