/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useCallback, useEffect, useRef, useState, type ComponentType } from "react";
import FileText from "lucide-react/dist/esm/icons/file-text";
import RefreshCw from "lucide-react/dist/esm/icons/refresh-cw";
import Check from "lucide-react/dist/esm/icons/check";
import Pencil from "lucide-react/dist/esm/icons/pencil";
import ChevronLeft from "lucide-react/dist/esm/icons/chevron-left";
import ChevronRight from "lucide-react/dist/esm/icons/chevron-right";
import { TooltipButton } from "./TooltipButton";
import { type MarkdownConfig } from "@ninide/ui-markdown";
import { useSlotComponents } from "@ninide/ui-runtime/client";
import { MessagePartRegistry } from "./MessagePartRegistry";
import { MessageRewindMenu } from "../parts/MessageRewindMenu";
import { InlineApprovalHint } from "../parts/InlineApprovalHint";
import { MessageMeta } from "../parts/MessageMeta";
import { UserBubble } from "../parts/UserBubble";
import type { ComposerProps } from "./Composer";
import { CopyIconButton } from "../parts/CopyIconButton";
import { FeedbackButtons } from "../parts/FeedbackButtons";
import { LoadingRow } from "./LoadingRow";
import { TurnErrorCard } from "./TurnErrorCard";
import { useThemeSnapshot } from "@ninide/ui-theme/client";
import type { ChatMessage, ToolCallView } from "@ninide/ui-state/session-store";
import { EXPERT_PERSONA_BEGIN, EXPERT_PERSONA_END } from "../controller/personaMarkers";
import { useRendererContributions, useRendererSlot } from "@/lib/runtime/rendererPluginRuntime";
import { RendererContributionView, RendererSlotView } from "@ninide/ui-workbench";

function stripPersona(text: string): string {
  const begin = text.indexOf(EXPERT_PERSONA_BEGIN);
  if (begin === -1) return text;
  const end = text.indexOf(EXPERT_PERSONA_END, begin);
  if (end === -1) return text;
  const after = end + EXPERT_PERSONA_END.length;
   
  const rest = text.slice(after).replace(/^\n+/, "");
  return (text.slice(0, begin) + rest).trim();
}

function MessageItemInner({
  message,
  streaming,
  markdownConfig,
  sessionId,
  onOpenTool,
  onEditResend,
  onInlineResend,
  onStepRevision,
  onRetry,
  onToast,
  onEditAssistantMessage,
  onResendAfterAssistantEdit,
  onOpenSettings,
  rewindPromptIndex,
  onRewindTo,
  allowFork,
  onForkFromHere,
  editComposerProps,
}: {
  message: ChatMessage;
  streaming: boolean;
  markdownConfig?: MarkdownConfig;
  /** @deprecated kept for call-site compatibility; unused after compact tools. */
  cwd?: string;
   
  sessionId?: string;
  onToast?: (msg: string) => void;
   
  onOpenTool?: (tc: ToolCallView) => void;
   
  onEditResend?: (text: string) => void;

  onInlineResend?: (messageId: string, text: string) => Promise<boolean | void> | boolean | void;

  onEditAssistantMessage?: (messageId: string, newMarkdown: string) => void;

  onResendAfterAssistantEdit?: (messageId: string) => void;

  onStepRevision?: (messageId: string, direction: -1 | 1) => void;

  onRetry?: () => void;

  onOpenSettings?: () => void;

  rewindPromptIndex?: number;
   
  onRewindTo?: (promptIndex: number) => Promise<void> | void;
   
  allowFork?: boolean;
  onForkFromHere?: () => void;
  editComposerProps?: Omit<ComposerProps, "streaming" | "onSend" | "onCancel">;
}) {

  const theme = useThemeSnapshot((s) => s.current());

  const wasStreamingRef = useRef(false);
  const [justCompleted, setJustCompleted] = useState(false);
  useEffect(() => {
    if (streaming) {
      wasStreamingRef.current = true;
    } else if (wasStreamingRef.current && message.complete) {
       
      wasStreamingRef.current = false;
      setJustCompleted(true);
      const t = window.setTimeout(() => setJustCompleted(false), 320);
      return () => window.clearTimeout(t);
    }
  }, [streaming, message.complete]);
  const pluginMessageContributions = useRendererContributions("message");
  const pluginMessageSlots = useRendererSlot("conversation.message.footer");

  const copyText = useCallback(
    (text: string, label: string) => {
      if (navigator.clipboard?.writeText) {
        navigator.clipboard
          .writeText(text)
          .then(() => onToast?.(label))
          .catch(() => onToast?.("Could not copy."));
      } else {
        onToast?.("Clipboard access is unavailable in this environment.");
      }
    },
    [onToast],
  );

  const plainText = message.parts
    .filter((p) => p.kind === "text")
    .map((p) => (message.role === "user" ? stripPersona(p.text) : p.text))
    .join("\n");

  const userDisplayedText = (() => {
    if (message.role !== "user") return plainText;
    const revs = message.revisions;
    if (!revs || revs.length === 0) return plainText;
    const idx = Math.min(
      Math.max(1, message.activeRevision ?? revs.length),
      revs.length,
    );
    return revs[idx - 1] ?? plainText;
  })();

  const revisionPager =
    message.role === "user" &&
    message.revisions &&
    message.revisions.length > 1
      ? {
          current: Math.min(
            Math.max(1, message.activeRevision ?? message.revisions.length),
            message.revisions.length,
          ),
          total: message.revisions.length,
        }
      : null;

  const markdownText = message.parts
    .map((p) => {
      if (p.kind === "text") return p.text;
      if (p.kind === "thought") return `<details>\n<summary>Reasoning</summary>\n\n${p.text}\n\n</details>`;
      return "";
    })
    .filter(Boolean)
    .join("\n\n");

  const [draftOpen, setDraftOpen] = useState(false);
  const [draftInitial, setDraftInitial] = useState("");

  const [inlineEditing, setInlineEditing] = useState(false);
  const [inlineDraft, setInlineDraft] = useState("");
  const inlineEditorImpls = useSlotComponents("editor.body");
  const InlineEditorImpl = inlineEditorImpls[0] as
    | ComponentType<{
        value?: string;
        format?: "html" | "markdown";
        onChange?: (next: string) => void;
        editable?: boolean;
        placeholder?: string;
      }>
    | undefined;
  const draftImpls = useSlotComponents("editor.draft");
  const DraftImpl = draftImpls[0] as
    | ComponentType<{
        open: boolean;
        onClose?: () => void;
        onApply?: (md: string) => void;
        onCopy?: (md: string) => void;
        initialMarkdown?: string;
        title?: string;
      }>
    | undefined;

  useEffect(() => {
    if (!inlineEditing) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setInlineEditing(false);
        setInlineDraft("");
      } else if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        if (!onEditAssistantMessage) return;
        e.preventDefault();
        onEditAssistantMessage(message.id, inlineDraft);
        setInlineEditing(false);
        setInlineDraft("");
        onToast?.("Changes saved.");
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [inlineEditing, inlineDraft, message.id, onEditAssistantMessage, onToast]);
  if (message.role === "user") {

    const fileParts = message.parts.filter((p) => p.kind === "file");
    return (
      <UserBubble
        message={message}
        userDisplayedText={userDisplayedText}
        fileParts={fileParts}
        revisionPager={revisionPager}
        onStepRevision={onStepRevision}
        onEditResend={onEditResend}
        onInlineResend={onInlineResend}
        onToast={onToast}
        copyText={copyText}
        editComposerProps={editComposerProps}
      />
    );
  }

  const metaProps = (() => {
    const createdAt = message.createdAt;
    if (typeof createdAt !== "number") return null;
    const isStreaming = streaming && !message.complete;
    const completedAt = message.completedAt;
    const durationMs =
      typeof completedAt === "number"
        ? Math.max(0, completedAt - createdAt)
        : null;
    return {
      createdAt,
      durationMs,
      isStreaming,
      modelId: message.modelId,
      outputTokens: message.outputTokens,

      inputTokens: message.inputTokens,
    };
  })();

  if (
    message.role === "assistant" &&
    message.complete &&
    message.parts.length === 0 &&
    !message.error
  ) {
    return null;
  }

  const lastPart = message.parts[message.parts.length - 1];
  const hasInProgressTool = message.parts.some(
    (part) => part.kind === "tool_call" && part.toolCall.status === "in_progress",
  );
  const showBottomLoading =
    !message.complete &&
    (message.parts.length === 0 ||
      (streaming && !hasInProgressTool && lastPart?.kind !== "text"));

  const rootCls = justCompleted
    ? "msg msg--assistant msg--just-completed"
    : streaming
      ? "msg msg--assistant msg--streaming"
      : "msg msg--assistant";
  return (
    <div className={rootCls}>
      <div>
        <div className="msg__body">
          {inlineEditing && InlineEditorImpl ? (
            <div className="msg__inline-editor" data-testid="message-inline-editor">
              <InlineEditorImpl
                value={inlineDraft}
                format="markdown"
                editable
                onChange={(v) => setInlineDraft(v)}
                placeholder="Edit this response in the rich-text editor..."
              />
              <div className="msg__inline-editor-actions">
                <button
                  type="button"
                  className="msg__action-btn"
                  onClick={() => {
                    setInlineEditing(false);
                    setInlineDraft("");
                  }}
                  data-testid="message-inline-edit-cancel"
                >
                  Cancel (Esc)
                </button>
                <button
                  type="button"
                  className="msg__action-btn"
                  onClick={() => {
                    if (!onEditAssistantMessage) return;
                    onEditAssistantMessage(message.id, inlineDraft);
                    setInlineEditing(false);
                    setInlineDraft("");
                    onToast?.("Changes saved.");
                  }}
                  data-testid="message-inline-edit-apply"
                >
                  Apply
                </button>
                {onResendAfterAssistantEdit && onEditAssistantMessage && (
                  <button
                    type="button"
                    className="msg__action-btn msg__action-btn--primary"
                    onClick={() => {
                      onEditAssistantMessage(message.id, inlineDraft);
                      setInlineEditing(false);
                      setInlineDraft("");
                      onResendAfterAssistantEdit(message.id);
                    }}
                    data-testid="message-inline-edit-apply-resend"
                  >
                    Apply and regenerate
                  </button>
                )}
              </div>
            </div>
          ) : null}
          {null}
          {message.error && (
            <TurnErrorCard
              error={message.error}
              onRetry={onRetry}
              onOpenSettings={onOpenSettings}
              onToast={onToast}
            />
          )}
          <MessagePartRegistry
            parts={message.parts}
            messageId={message.id}
            isStreaming={streaming && !message.complete}
            complete={message.complete}
            theme={theme}
            markdownConfig={markdownConfig}
            onOpenTool={onOpenTool ? (toolCallId) => {
               
              const target = message.parts.find(
                (part) => part.kind === "tool_call" && part.toolCall.toolCallId === toolCallId,
              );
              if (target && target.kind === "tool_call") onOpenTool(target.toolCall);
            } : undefined}
            onToast={onToast}
          />
          {showBottomLoading && <LoadingRow activeLastPartKind={lastPart?.kind} />}
          {pluginMessageContributions.map((contribution) => (
            <div key={contribution.id} className="msg__plugin-contribution">
              <RendererContributionView contribution={contribution} onPlaceholder={onToast} />
            </div>
          ))}
          {pluginMessageSlots.map((entry) => (
            <RendererSlotView key={String(entry.options.id ?? entry.options.key ?? entry.options.name)} entry={entry} className="msg__plugin-contribution" />
          ))}
        </div>
        {null}
        {message.complete &&
          (plainText || message.error || typeof rewindPromptIndex === "number") && (
          <div className="msg__footer">
            {plainText && (
              <CopyIconButton
                tooltip="Copy plain text"
                copiedTooltip="Copied"
                onCopy={() => copyText(plainText, "Copied")}
              />
            )}
            {plainText && (
              <CopyIconButton
                tooltip="Copy Markdown source"
                copiedTooltip="Markdown copied"
                onCopy={() => copyText(markdownText, "Markdown copied")}
                idleIcon={<FileText size={14} strokeWidth={1.75} />}
                copiedIcon={<Check size={14} strokeWidth={2} />}
              />
            )}
            {DraftImpl && markdownText && (
              <TooltipButton
                className="msg__action-btn"
                tooltip="Open this response in the draft editor (Tiptap, tables, math, and Mermaid)"
                onClick={() => {
                  setDraftInitial(markdownText);
                  setDraftOpen(true);
                }}
                aria-label="Edit as draft"
                data-testid="message-draft-button"
              >
                <Pencil size={14} strokeWidth={1.75} />
              </TooltipButton>
            )}
            {InlineEditorImpl && markdownText && !inlineEditing && (
              <TooltipButton
                className="msg__action-btn"
                tooltip="Edit this response inline (rich text; Esc to cancel; ⌘/Ctrl+Enter to apply and optionally regenerate)"
                onClick={() => {
                  setInlineDraft(markdownText);
                  setInlineEditing(true);
                }}
                aria-label="Edit inline"
                data-testid="message-inline-edit-button"
              >
                <Pencil size={14} strokeWidth={1.75} />
                <span style={{ marginLeft: 2 }}>↳</span>
              </TooltipButton>
            )}
            {null}
            {(plainText || (DraftImpl && markdownText)) && (
              <span className="msg__actions-divider" aria-hidden="true" />
            )}
            {onRetry && (
              <TooltipButton
                className="msg__action-btn"
                tooltip="Regenerate response"
                onClick={onRetry}
                aria-label="Retry"
              >
                <RefreshCw size={14} strokeWidth={1.75} />
              </TooltipButton>
            )}
            <span className="msg__actions-divider" aria-hidden="true" />
            {null}
            {message.role === "assistant" && (
              <MessageRewindMenu
                messageId={message.id}
                promptIndex={rewindPromptIndex}
                sessionId={sessionId}
                allowFork={allowFork}
                onRewind={onRewindTo ? (p) => onRewindTo(p.promptIndex) : undefined}
                onFork={onForkFromHere}
                onToast={onToast}
              />
            )}
            {sessionId && (
              <FeedbackButtons sessionId={sessionId} messageId={message.id} />
            )}
          </div>
        )}
        {message.complete && metaProps && <MessageMeta {...metaProps} />}
        {DraftImpl ? (
          <DraftImpl
            open={draftOpen}
            onClose={() => setDraftOpen(false)}
            onApply={(md) => {
              setDraftOpen(false);
              onToast?.(md ? `Draft applied (${md.length} characters).` : "Draft is empty.");
            }}
            onCopy={(md) => {
              void navigator.clipboard?.writeText(md).then(
                () => onToast?.("Draft Markdown copied to the clipboard."),
                () => onToast?.("Clipboard access is unavailable."),
              );
            }}
            initialMarkdown={draftInitial}
          />
        ) : null}
        {null}
        {message.role === "assistant" && sessionId && (
          <InlineApprovalHint sessionId={sessionId} />
        )}
      </div>
    </div>
  );
}

export const MessageItem = memo(MessageItemInner, (prev, next) => {
  return (
    prev.message === next.message &&
    prev.streaming === next.streaming &&
    prev.markdownConfig === next.markdownConfig &&
    prev.cwd === next.cwd &&
    prev.sessionId === next.sessionId &&
    prev.onToast === next.onToast &&
    prev.onOpenTool === next.onOpenTool &&
    prev.onEditResend === next.onEditResend &&
    prev.onInlineResend === next.onInlineResend &&
    prev.onRetry === next.onRetry &&
    prev.onOpenSettings === next.onOpenSettings &&

    prev.rewindPromptIndex === next.rewindPromptIndex &&
    prev.allowFork === next.allowFork &&
    prev.onRewindTo === next.onRewindTo &&
    prev.onForkFromHere === next.onForkFromHere &&
    prev.onEditAssistantMessage === next.onEditAssistantMessage &&
    prev.onResendAfterAssistantEdit === next.onResendAfterAssistantEdit
  );
});
