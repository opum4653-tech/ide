/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useMemo, useRef, type ReactNode } from "react";
import { buildTimeline, type TimelineNode } from "@/lib/ui/timelineUtils";
import type { ChatMessage } from "@app/ui-state/session-store";
import { MessageItem } from "../../components/MessageItem";
import type { ComposerProps } from "../../components/Composer";
import { isFindHit } from "../../components/FindBar";

export type UseChatViewTimelineParams = {
  messages: ChatMessage[];
  streaming: boolean;
  streamingMessageId: string | null;
  markdownConfig: unknown;
  cwd?: string;
  sessionId?: string | null;
  onToast?: (msg: string) => void;
   
  handleOpenTool: (tc: import("@app/ui-state/session-store").ToolCallView) => void;
   
  handleEditResend: (text: string) => void;
   
  setEditResendOriginId: (id: string) => void;
   
  handleStepRevision: (messageId: string, direction: -1 | 1) => void;
   
  handleInlineResend: (messageId: string, text: string) => Promise<boolean | void> | boolean | void;
   
  handleEditAssistantMessage: (messageId: string, newMarkdown: string) => void;
   
  handleResendAfterAssistantEdit: (messageId: string) => void;
   
  handleRetry: () => Promise<void>;
  handleContinueError?: () => void;
  onOpenSettings?: () => void;

  turnStartRef: React.MutableRefObject<number | null>;
   
  findOpen: boolean;
  findHits: readonly string[];
  findCurrent: string | null;
   
  promptIndexByMessageId?: ReadonlyMap<string, number>;
   
  onRewindTo?: (promptIndex: number) => Promise<void> | void;
   
  allowFork?: boolean;
   
  onForkFromHere?: () => void;

  onCancel?: () => void;

  editComposerProps?: Omit<ComposerProps, "streaming" | "onSend" | "onCancel">;
};

export type UseChatViewTimelineResult = {
  timeline: readonly TimelineNode[];
  renderTimelineNode: (args: { node: TimelineNode; index: number }) => ReactNode;
};

export function useChatViewTimeline({
  messages,
  streaming,
  streamingMessageId,
  markdownConfig,
  cwd,
  sessionId,
  onToast,
  handleOpenTool,
  handleEditResend,
  setEditResendOriginId,
  handleStepRevision,
  handleInlineResend,
  handleEditAssistantMessage,
  handleResendAfterAssistantEdit,
  handleRetry,
  handleContinueError,
  onOpenSettings,
  turnStartRef,
  findOpen,
  findHits,
  findCurrent,
  promptIndexByMessageId,
  onRewindTo,
  allowFork,
  onForkFromHere,
  onCancel,
  editComposerProps,
}: UseChatViewTimelineParams): UseChatViewTimelineResult {
  const timeline = useMemo(() => buildTimeline(messages), [messages]);
  const messagesLength = messages.length;
  const lastUserMessageId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i]?.role === "user") return messages[i]!.id;
    }
    return null;
  }, [messages]);
  const editResendHandlersRef = useRef<{
    setOrigin: typeof setEditResendOriginId;
    resend: typeof handleEditResend;
    map: Map<string, (text: string) => void>;
  }>({ setOrigin: setEditResendOriginId, resend: handleEditResend, map: new Map() });
  if (
    editResendHandlersRef.current.setOrigin !== setEditResendOriginId ||
    editResendHandlersRef.current.resend !== handleEditResend
  ) {
    editResendHandlersRef.current = {
      setOrigin: setEditResendOriginId,
      resend: handleEditResend,
      map: new Map(),
    };
  }
  const getEditResendHandler = useCallback((messageId: string) => {
    let fn = editResendHandlersRef.current.map.get(messageId);
    if (!fn) {
      fn = (text: string) => {
        editResendHandlersRef.current.setOrigin(messageId);
        editResendHandlersRef.current.resend(text);
      };
      editResendHandlersRef.current.map.set(messageId, fn);
    }
    return fn;
  }, []);

  const renderTimelineNode = useCallback(
    ({ node }: { node: TimelineNode; index: number }) => {
      if (node.kind === "date-divider") {
        return (
          <div key={node.key} className="timeline-divider timeline-divider--date">
            {node.label}
          </div>
        );
      }
      if (node.kind === "model-divider") {
        return (
          <div key={node.key} className="timeline-divider timeline-divider--model">
            {node.label}
          </div>
        );
      }
      const m = node.message as ChatMessage;
      const idx = node.index;
      const isLastAssistant = m.role === "assistant" && idx === messagesLength - 1;
      const isTurnFinalAssistant =
        m.role === "assistant" && (idx === messagesLength - 1 || messages[idx + 1]?.role === "user");
      const findCls =
        findOpen && isFindHit(findHits as string[], m.id)
          ? m.id === findCurrent
            ? " msg-wrap--find-current"
            : " msg-wrap--find-hit"
          : "";
      return (
        <div key={m.id} className={"msg-wrap" + findCls} data-msg-id={m.id}>
          <MessageItem
            message={m}
            streaming={streaming && m.id === streamingMessageId}
            markdownConfig={markdownConfig as never}
            cwd={cwd}
            sessionId={sessionId ?? undefined}
            onToast={onToast}
            onOpenTool={handleOpenTool}
            onEditResend={getEditResendHandler(m.id)}
            onStepRevision={handleStepRevision}
            onInlineResend={m.role === "user" ? handleInlineResend : undefined}
            onRetry={isLastAssistant && !streaming && m.complete ? handleRetry : undefined}
            onContinueError={isLastAssistant && !streaming && m.complete ? handleContinueError : undefined}
            onOpenSettings={onOpenSettings}
            onEditAssistantMessage={
              m.role === "assistant" && m.complete ? handleEditAssistantMessage : undefined
            }
            onResendAfterAssistantEdit={
              m.role === "assistant" && m.complete
                ? handleResendAfterAssistantEdit
                : undefined
            }

            rewindPromptIndex={promptIndexByMessageId?.get(m.id)}
            onRewindTo={onRewindTo}
            allowFork={allowFork}
            isLastAssistant={isLastAssistant}
            isTurnFinalAssistant={isTurnFinalAssistant}
            showStop={Boolean(streaming && onCancel && m.role === "user" && m.id === lastUserMessageId)}
            onCancel={onCancel}
            onForkFromHere={m.role === "assistant" ? onForkFromHere : undefined}
            editComposerProps={m.role === "user" ? editComposerProps : undefined}
          />
        </div>
      );
    },
    [
      messages,
      messagesLength,
      streaming,
      streamingMessageId,
      markdownConfig,
      cwd,
      sessionId,
      onToast,
      handleOpenTool,
      handleEditResend,
      setEditResendOriginId,
      handleStepRevision,
      handleInlineResend,
      handleEditAssistantMessage,
      handleResendAfterAssistantEdit,
      handleRetry,
      handleContinueError,
      onOpenSettings,
      turnStartRef,
      findOpen,
      findHits,
      findCurrent,
      promptIndexByMessageId,
      onRewindTo,
      allowFork,
      onForkFromHere,
      editComposerProps,
    ],
  );

  return { timeline, renderTimelineNode };
}
