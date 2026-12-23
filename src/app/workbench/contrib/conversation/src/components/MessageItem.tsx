/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import RefreshCw from "lucide-react/dist/esm/icons/refresh-cw";
import Volume2 from "lucide-react/dist/esm/icons/volume-2";
import VolumeX from "lucide-react/dist/esm/icons/volume-x";
import { useAgentRuntimeConfig } from "@app/ui-contract/pi-client";
import { speakAssistantReply, stopSpeechSynthesis } from "../composer/controller/chimes";
import { TooltipButton } from "./TooltipButton";
import { type MarkdownConfig } from "@app/ui-markdown";
import { useSlotComponents } from "@app/ui-runtime/client";
import { MessagePartRegistry } from "./MessagePartRegistry";
import { hasLiveTrailingActivityGroup } from "@/lib/ui/messagePartRenderables";
import { MessageRewindMenu } from "../parts/MessageRewindMenu";
import { InlineApprovalHint } from "../parts/InlineApprovalHint";
import { MessageMeta } from "../parts/MessageMeta";
import { UserBubble } from "../parts/UserBubble";
import type { ComposerProps } from "./Composer";
import { CopyIconButton } from "../parts/CopyIconButton";
import { CriticResultCard } from "../parts/CriticResultCard";
import { FeedbackButtons } from "../parts/FeedbackButtons";
import { BrainArtifactCard } from "../parts/BrainArtifactCard";
import { LoadingRow } from "./LoadingRow";
import { TurnErrorCard } from "./TurnErrorCard";
import { useThemeSnapshot } from "@app/ui-theme/client";
import { useSessionStore, type ChatMessage, type ToolCallView } from "@app/ui-state/session-store";
import { EXPERT_PERSONA_BEGIN, EXPERT_PERSONA_END } from "../controller/personaMarkers";
import { useRendererContributions, useRendererSlot } from "@/lib/runtime/rendererPluginRuntime";
import { RendererContributionView, RendererSlotView } from "@app/ui-workbench";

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
  onContinueError,
  onToast,
  onEditAssistantMessage,
  onResendAfterAssistantEdit,
  onOpenSettings,
  rewindPromptIndex,
  onRewindTo,
  allowFork,
  isLastAssistant = false,
  isTurnFinalAssistant = true,
  showStop,
  onCancel,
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

  onContinueError?: () => void;

  onOpenSettings?: () => void;

  rewindPromptIndex?: number;
   
  onRewindTo?: (promptIndex: number) => Promise<void> | void;
   
  allowFork?: boolean;
  isLastAssistant?: boolean;
  isTurnFinalAssistant?: boolean;
  showStop?: boolean;
  onCancel?: () => void;
  onForkFromHere?: () => void;
  editComposerProps?: Omit<ComposerProps, "streaming" | "onSend" | "onCancel">;
}) {

  const theme = useThemeSnapshot((s) => s.current());
  const runtimeCfg = useAgentRuntimeConfig();
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    return () => {
      if (speaking) stopSpeechSynthesis();
    };
  }, [speaking]);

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

  const plainText = useMemo(
    () =>
      message.parts
        .filter((p) => p.kind === "text")
        .map((p) => (message.role === "user" ? stripPersona(p.text) : p.text))
        .join("\n"),
    [message.parts, message.role],
  );

  const handleOpenToolPart = useCallback(
    (toolCallId: string) => {
      if (!onOpenTool) return;
      const target = message.parts.find(
        (part) => part.kind === "tool_call" && part.toolCall.toolCallId === toolCallId,
      );
      if (target && target.kind === "tool_call") onOpenTool(target.toolCall);
    },
    [message.parts, onOpenTool],
  );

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
  const isRetryingPhase = useSessionStore((s) => s.phase.kind === "retrying");
  const currentSessionId = useSessionStore((s) => s.sessionId);
  const errorDismissKey = `${currentSessionId ?? "active"}:${message.id}`;
  const isErrorDismissed = useSessionStore((s) => s.dismissedErrorIds.has(errorDismissKey));
  const dismissErrorMessage = useSessionStore((s) => s.dismissErrorMessage);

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
        rewindPromptIndex={rewindPromptIndex}
        onRewindTo={onRewindTo}
        showStop={showStop}
        onCancel={onCancel}
      />
    );
  }

  const metaProps = (() => {
    const createdAt = message.createdAt;
    if (typeof createdAt !== "number") return null;
    const isStreaming = streaming && !message.complete;
    const completedAt = message.completedAt;
    const durationMs =
      typeof message.durationMs === "number" && Number.isFinite(message.durationMs) && message.durationMs > 0
        ? message.durationMs
        : typeof completedAt === "number"
          ? Math.max(0, completedAt - createdAt)
          : null;
    return {
      createdAt,
      durationMs,
      isStreaming,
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

  const isCurrentlyStreaming = Boolean(streaming && !message.complete);
  const lastPart = message.parts[message.parts.length - 1];
  const tailIsActivityGroup = hasLiveTrailingActivityGroup(message.parts, isCurrentlyStreaming);
  const hasInProgressTool = message.parts.some(
    (part) => part.kind === "tool_call" && part.toolCall.status === "in_progress",
  );
  const showFocusLoading =
    !message.complete && streaming && Boolean(message.activeFocus) && !tailIsActivityGroup;
  const showBottomLoading =
    !message.complete &&
    !tailIsActivityGroup &&
    !showFocusLoading &&
    ((streaming && isRetryingPhase) ||
      (!message.activeFocus &&
        (message.parts.length === 0 || (streaming && !hasInProgressTool && lastPart?.kind !== "text"))));

  const rootCls = streaming ? "msg msg--assistant msg--streaming" : "msg msg--assistant";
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
          <MessagePartRegistry
            parts={message.parts}
            messageId={message.id}
            isStreaming={isCurrentlyStreaming}
            complete={message.complete}
            activeFocus={message.activeFocus}
            messageCreatedAt={message.createdAt}
            messageCompletedAt={message.completedAt}
            theme={theme}
            markdownConfig={markdownConfig}
            onOpenTool={onOpenTool ? handleOpenToolPart : undefined}
            onToast={onToast}
          />
          {message.error && (
            <TurnErrorCard
              error={message.error}
              dismissed={isErrorDismissed}
              onDismiss={() => dismissErrorMessage(currentSessionId, message.id)}
              onRetry={onContinueError ?? onRetry}
              onOpenSettings={onOpenSettings}
              onToast={onToast}
            />
          )}
          {showFocusLoading && (
            <LoadingRow focusLabel={message.activeFocus} startedAt={message.createdAt} />
          )}
          {showBottomLoading && (
            <LoadingRow activeLastPartKind={lastPart?.kind} startedAt={message.createdAt} />
          )}
          {message.complete &&
            (message as { compactionNotice?: { tokensBefore?: number; tokensAfter?: number } }).compactionNotice && (() => {
              const cn = (message as { compactionNotice?: { tokensBefore?: number; tokensAfter?: number } }).compactionNotice!;
              const saved =
                typeof cn.tokensBefore === "number" && typeof cn.tokensAfter === "number"
                  ? Math.max(0, cn.tokensBefore - cn.tokensAfter)
                  : undefined;
              return (
                <div className="chat-card chat-card--done" data-testid="compaction-notice-chip">
                  <div className="chat-card__header">
                    <div className="chat-card__toggle">
                      <span className="chat-card__verb">Context condensed</span>
                      {saved !== undefined && saved > 0 && (
                        <span className="chat-card__target">{saved.toLocaleString()} tokens reclaimed</span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })()}
          {pluginMessageContributions.map((contribution) => (
            <div key={contribution.id} className="msg__plugin-contribution">
              <RendererContributionView contribution={contribution} onPlaceholder={onToast} />
            </div>
          ))}
          {pluginMessageSlots.map((entry) => (
            <RendererSlotView key={String(entry.options.id ?? entry.options.key ?? entry.options.name)} entry={entry} className="msg__plugin-contribution" />
          ))}
          {message.complete && message.criticVerdict && (
            <CriticResultCard verdict={message.criticVerdict} />
          )}
          {message.complete && message.role === "assistant" && isLastAssistant && isTurnFinalAssistant !== false && sessionId && (
            <BrainArtifactCard sessionId={sessionId} onToast={onToast} />
          )}
        </div>
        {message.complete &&
          (message.role !== "assistant" || isTurnFinalAssistant !== false) &&
          (plainText || message.error || typeof rewindPromptIndex === "number" || metaProps) && (
          <div className="msg__footer">
            {plainText && (
              <CopyIconButton
                tooltip="Copy"
                copiedTooltip="Copied"
                onCopy={() => copyText(plainText, "Copied")}
              />
            )}
            {runtimeCfg.voiceSpeakerButtonEnabled !== false && plainText && (
              <TooltipButton
                className="msg__action-btn"
                tooltip={speaking ? "Stop reading aloud" : "Read aloud"}
                onClick={() => {
                  if (speaking) {
                    stopSpeechSynthesis();
                    setSpeaking(false);
                  } else {
                    const started = speakAssistantReply(plainText, runtimeCfg, { force: true });
                    setSpeaking(started);
                  }
                }}
                aria-label={speaking ? "Stop reading aloud" : "Read aloud"}
                data-testid="message-speak-button"
              >
                {speaking ? <VolumeX size={14} strokeWidth={1.75} /> : <Volume2 size={14} strokeWidth={1.75} />}
              </TooltipButton>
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
            {metaProps && <MessageMeta {...metaProps} />}
          </div>
        )}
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
    prev.onContinueError === next.onContinueError &&
    prev.onOpenSettings === next.onOpenSettings &&

    prev.rewindPromptIndex === next.rewindPromptIndex &&
    prev.allowFork === next.allowFork &&
    prev.isTurnFinalAssistant === next.isTurnFinalAssistant &&
    prev.onRewindTo === next.onRewindTo &&
    prev.onForkFromHere === next.onForkFromHere &&
    prev.onEditAssistantMessage === next.onEditAssistantMessage &&
    prev.onResendAfterAssistantEdit === next.onResendAfterAssistantEdit
  );
});
