/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState } from "react";
import Pencil from "lucide-react/dist/esm/icons/pencil";
import Copy from "lucide-react/dist/esm/icons/copy";
import Check from "lucide-react/dist/esm/icons/check";
import Clock3 from "lucide-react/dist/esm/icons/clock-3";
import { TooltipButton } from "../components/TooltipButton";
import { Composer, type ComposerProps } from "../components/Composer";
import { FilePreview } from "@app/ui-workbench";
import type { ChatMessage } from "@app/ui-state/session-store";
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
  editComposerProps,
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
}) {
  const [editing, setEditing] = useState(false);
  const [editNonce, setEditNonce] = useState(0);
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
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [editing]);

  const startEdit = () => {
    if (!onInlineResend) return;
    setEditNonce((n) => n + 1);
    setEditing(true);
  };

  const cancelEdit = () => {
    setEditing(false);
  };

  return (
    <div className={editing ? "msg msg--user msg--user-editing" : "msg msg--user"}>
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
          <div
            ref={editContainerRef}
            className="msg__edit-composer"
            data-testid="user-bubble-edit"
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                cancelEdit();
              }
            }}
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
              idleIcon={<Copy size={12} strokeWidth={1.75} />}
              copiedIcon={<Check size={12} strokeWidth={2} />}
            />
            {onInlineResend && (
              <TooltipButton
                className="msg__action-btn"
                tooltip="Edit (or double-click the message)"
                onClick={startEdit}
                data-testid="user-bubble-edit-btn"
                aria-label="Edit message"
              >
                <Pencil size={12} strokeWidth={1.75} />
              </TooltipButton>
            )}
            {onEditResend && !onInlineResend && (
              <TooltipButton
                className="msg__action-btn"
                tooltip="Edit and resend"
                onClick={() => onEditResend(userDisplayedText)}
                aria-label="Edit and resend"
              >
                <Pencil size={12} strokeWidth={1.75} />
              </TooltipButton>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
