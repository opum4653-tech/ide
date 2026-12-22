/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ReactNode, RefCallback } from "react";
import { useT } from "@app/ui-locale/client";
import type { ChatMessage } from "@app/ui-state/session-store";
import type { TimelineNode } from "@/lib/ui/timelineUtils";
import { ConversationBody } from "../../components/conversationSlots";
import { ConversationViewOutlet } from "../../components/conversationView";
import { FileChangesPanel } from "../../components/FileChangesPanel";
import { TeamStatusView } from "@app/ui-workbench";
import { SubagentPanel } from "@app/ui-collaboration";
import { TurnMinimap } from "./TurnMinimap";

type SubagentPanelProps = {
  messages: ChatMessage[];
  cwd?: string;
  onOpenSession?: (sessionId: string, cwd?: string) => void | Promise<void>;
};

export type ChatViewScrollStageProps = {
  scrollRef: React.RefObject<HTMLDivElement | null>;
  stickScrollRef?: RefCallback<HTMLDivElement>;
  stickContentRef?: RefCallback<HTMLDivElement>;
  sessionTitle?: string;
  readOnlySubagent: boolean;
  fileChangesOpen: boolean;
  subagentsOpen: boolean;
  teamsOpen: boolean;
  extraToolCards?: ReactNode;
  timeline: readonly TimelineNode[];
  renderNode: (args: { node: TimelineNode; index: number }) => ReactNode;
  sessionId?: string;
  streaming: boolean;
  useVirtualList: boolean;
  messages: readonly ChatMessage[];
  onJumpToTurn?: (id: string, messageIndex: number) => void;
  cwd?: string;
  onOpenSession?: (sessionId: string, cwd?: string) => void | Promise<void>;
  activeView: string;
   
  emptyState: ReactNode;
   
  timelineList: ReactNode;
  unreadCount: number;
  onJumpToBottom: () => void;

  SubagentPanelImpl?: React.ComponentType<SubagentPanelProps>;
};

export function ChatViewScrollStage(props: ChatViewScrollStageProps) {
  const readOnlySubagentLabel = useT("chatView.readOnlySubagent");
  const hasMessages = props.messages.length > 0;
  const SubagentPanelResolved = props.SubagentPanelImpl ?? SubagentPanel;
  return (
    <div className="chatview__stage-wrap">
      <TurnMinimap
        messages={props.messages}
        scrollRef={props.scrollRef}
        onJumpToTurn={props.onJumpToTurn}
        sessionTitle={props.sessionTitle}
      />
      <div className="chatview__scroll" ref={props.stickScrollRef ?? (props.scrollRef as unknown as React.Ref<HTMLDivElement>)}>
      <div className="chatview__inner" ref={props.stickContentRef}>
        {hasMessages && props.sessionTitle && (
          <h1 className="chatview__title" title={props.sessionTitle}>
            {props.sessionTitle}
          </h1>
        )}
        {props.readOnlySubagent && (
          <div className="subagent-readonly-banner" role="status">
            {readOnlySubagentLabel}
          </div>
        )}
        {props.fileChangesOpen && (
          <FileChangesPanel
            messages={[...props.messages]}
            sessionId={props.sessionId}
            cwd={props.cwd}
          />
        )}
        {props.subagentsOpen && (
          <SubagentPanelResolved
            messages={[...props.messages]}
            cwd={props.cwd}
            onOpenSession={props.onOpenSession}
          />
        )}
        {props.teamsOpen && (
          <TeamStatusView messages={[...props.messages]} />
        )}
        {props.extraToolCards}
        <ConversationViewOutlet
          view={props.activeView}
          timeline={props.timeline}
          renderNode={props.renderNode}
          sessionId={props.sessionId}
          streaming={props.streaming}
          virtualized={props.useVirtualList}
          scrollRef={props.scrollRef as unknown as React.RefObject<HTMLElement | null>}
          fallback={
            <ConversationBody
              timeline={props.timeline}
              renderNode={props.renderNode}
              sessionId={props.sessionId}
              streaming={props.streaming}
              virtualized={props.useVirtualList}
              scrollRef={props.scrollRef as unknown as React.RefObject<HTMLElement | null>}
              fallback={props.timeline.length === 0 ? props.emptyState : props.timelineList}
            />
          }
        />
      </div>
      {props.unreadCount > 0 && (
        <button
          type="button"
          className="chatview__jump-bottom"
          onClick={props.onJumpToBottom}
          aria-label={`Jump to the end; ${props.unreadCount} new message${props.unreadCount === 1 ? "" : "s"}`}
          title="Jump to the end"
        >
          <span aria-hidden="true">↓</span>
          <span className="chatview__jump-bottom-badge">{props.unreadCount}</span>
        </button>
      )}
    </div>
    </div>
  );
}
