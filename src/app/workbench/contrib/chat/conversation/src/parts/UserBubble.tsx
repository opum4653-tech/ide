/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState } from "react";
import Copy from "lucide-react/dist/esm/icons/copy";
import Check from "lucide-react/dist/esm/icons/check";
import Clock3 from "lucide-react/dist/esm/icons/clock-3";
import Undo2 from "lucide-react/dist/esm/icons/undo-2";
import Square from "lucide-react/dist/esm/icons/square";
import { Composer, type ComposerProps } from "../components/Composer";
import { FilePreview } from "@app/workbench";
import type { ChatMessage } from "@app/state/sessionStore";
import { formatRelativeTime } from "@/lib/ui/duration";
import { CopyIconButton } from "./CopyIconButton";
import { isImageAttachment, MessageImageGallery } from "./ImageAttachmentCard";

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
  editComposerProps,
  rewindPromptIndex,
  onRewindTo,
  showStop,
  onCancel,
}: {
  message: ChatMessage;
  userDisplayedText: string;
  fileParts: Array<{ name: string; mediaType: string; data: string }>;
  revisionPager: RevisionPagerInfo;
  onStepRevision?: (messageId: string, direction: -1 | 1) => void;
  onEditResend?: (text: string) => void;
  onInlineResend?: (messageId: string, text: string) => Promise<boolean | void> | boolean | void;
  onToast?: (msg: string) => void;
  copyText: (text: string, label: string) => void;
  editComposerProps?: Omit<ComposerProps, "streaming" | "onSend" | "onCancel">;
  rewindPromptIndex?: number;
  onRewindTo?: (promptIndex: number) => Promise<void> | void;
  showStop?: boolean;
  onCancel?: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [editNonce, setEditNonce] = useState(0);
  const [cardHovered, setCardHovered] = useState(false);
  const editContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!editing) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (!target) return;
      if (editContainerRef.current?.contains(target)) return;
      if (target.closest?.('.app-dropdown, .dropdown-menu, [role="listbox"], [role="menu"], [role="dialog"], [role="alertdialog"]')) {
        return;
      }
      setEditing(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setEditing(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [editing]);

  const canEdit = Boolean(onInlineResend || onEditResend);

  const startEdit = () => {
    if (onInlineResend) {
      setEditNonce((n) => n + 1);
      setEditing(true);
    } else if (onEditResend) {
      onEditResend(userDisplayedText);
    }
  };

  const handleBubbleClick = () => {
    if (!canEdit) return;
    const selected = window.getSelection()?.toString() ?? "";
    if (selected.length > 0) return;
    startEdit();
  };

  const cancelEdit = () => {
    setEditing(false);
  };

  const imageParts = fileParts.filter((p) => isImageAttachment(p));
  const nonImageParts = fileParts.filter((p) => !isImageAttachment(p));

  return (
    <div
      className={editing ? "msg msg--user msg--user-editing" : "msg msg--user"}
      onMouseEnter={() => setCardHovered(true)}
      onMouseLeave={() => setCardHovered(false)}
    >
      <div>
        {imageParts.length > 0 && <MessageImageGallery images={imageParts} />}
        {nonImageParts.map((p, i) => (
          <FilePreview
            key={`f-${i}`}
            filename={p.name || "attachment"}
            content={toPreviewDataUrl(p.mediaType, p.data)}
          />
        ))}
        {editing ? (
          <div
            ref={editContainerRef}
            className="msg__edit-composer"
            data-testid="user-bubble-edit"
          >
            <Composer
              {...editComposerProps}
              streaming={false}
              apiReady={true}
              showMeta={false}
              initialText={userDisplayedText}
              externalText={userDisplayedText}
              externalTextNonce={editNonce}
              usageMsgCount={1}
              onSend={(text) => {
                const trimmed = text.trim();
                if (!trimmed || trimmed === userDisplayedText.trim()) {
                  setEditing(false);
                  return;
                }
                void Promise.resolve(onInlineResend?.(message.id, trimmed)).then((res) => {
                  if (res !== false) setEditing(false);
                });
              }}
              onCancel={cancelEdit}
            />
          </div>
        ) : (
          <div className="msg__user-card" data-testid="user-bubble-card">
            {canEdit ? (
              <div
                role="button"
                tabIndex={0}
                className="msg__bubble msg__bubble--editable"
                onClick={handleBubbleClick}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    startEdit();
                  }
                }}
                title="Click to edit message"
                data-testid="user-bubble-display"
              >
                <span className="msg__bubble-text" key={`r-${revisionPager?.current ?? 0}`}>
                  {userDisplayedText}
                </span>
              </div>
            ) : (
              <div
                className="msg__bubble"
                data-testid="user-bubble-display"
              >
                <span className="msg__bubble-text" key={`r-${revisionPager?.current ?? 0}`}>
                  {userDisplayedText}
                </span>
              </div>
            )}
            {showStop && cardHovered && onCancel && (
              <button
                type="button"
                className="msg__user-stop"
                onClick={onCancel}
                title="Stop generating"
                aria-label="Stop generating"
                data-testid="user-bubble-stop-btn"
              >
                <Square size={10} fill="currentColor" strokeWidth={1.75} aria-hidden="true" />
              </button>
            )}
            {typeof rewindPromptIndex === "number" && onRewindTo && (
              <button
                type="button"
                className="msg__user-rewind"
                onClick={() => void onRewindTo(rewindPromptIndex)}
                title="Undo and rewind to this message"
                aria-label="Undo and rewind to this message"
                data-testid="user-bubble-rewind-btn"
              >
                <Undo2 size={13} strokeWidth={1.75} aria-hidden="true" />
              </button>
            )}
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
          <div className="msg__actions msg__actions--user">
            {typeof message.createdAt === "number" && (
              <div className="msg__meta msg__meta--user" aria-label={formatRelativeTime(Date.now() - message.createdAt)}>
                <span className="msg__meta-icon" aria-hidden="true">
                  <Clock3 size={10} strokeWidth={1.75} />
                </span>
                <span className="msg__meta-time">{formatRelativeTime(Date.now() - message.createdAt)}</span>
              </div>
            )}
            <CopyIconButton
              tooltip="Copy"
              copiedTooltip="Copied"
              onCopy={() => copyText(userDisplayedText, "Copied")}
              idleIcon={<Copy size={13} strokeWidth={1.75} />}
              copiedIcon={<Check size={13} strokeWidth={2} />}
            />
          </div>
        )}
      </div>
    </div>
  );
}
