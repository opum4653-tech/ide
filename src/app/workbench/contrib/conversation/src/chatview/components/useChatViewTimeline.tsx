/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useMemo, type ReactNode } from "react";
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
  onOpenSettings?: () => void;

  turnStartRef: React.MutableRefObject<number | null>;
   
  findOpen: boolean;
  findHits: readonly string[];
  findCurrent: string | null;
   
  promptIndexByMessageId?: ReadonlyMap<string, number>;
   
  onRewindTo?: (promptIndex: number) => Promise<void> | void;
   
  allowFork?: boolean;
   
  onForkFromHere?: () => void;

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
}: UseChatViewTimelineParams): UseChatViewTimelineResult {
  const timeline = useMemo(() => buildTimeline(messages), [messages]);
  const messagesLength = messages.length;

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
            onEditResend={(text) => {
              setEditResendOriginId(m.id);
              handleEditResend(text);
            }}
            onStepRevision={handleStepRevision}
            onInlineResend={m.role === "user" ? handleInlineResend : undefined}
            onRetry={isLastAssistant && !streaming && m.complete ? handleRetry : undefined}
            onOpenSettings={onOpenSettings}
            onEditAssistantMessage={
              m.role === "assistant" && m.complete ? handleEditAssistantMessage : undefined
            }
            onResendAfterAssistantEdit={
              m.role === "assistant" && m.complete
                ? handleResendAfterAssistantEdit
                : undefined
            }

            rewindPromptIndex={
              m.role === "assistant" ? promptIndexByMessageId?.get(m.id) : undefined
            }
            onRewindTo={m.role === "assistant" ? onRewindTo : undefined}
            allowFork={allowFork}
            isTurnFinalAssistant={isTurnFinalAssistant}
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
