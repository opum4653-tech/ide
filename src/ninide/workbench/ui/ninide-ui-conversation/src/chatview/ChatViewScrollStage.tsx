 


















import type { ReactNode } from "react";
import type { ChatMessage } from "@ninide/ui-state/session-store";
import type { TimelineNode } from "@/lib/ui/timeline-utils";
import { ConversationBody } from "../conversation-slots";
import { ConversationViewOutlet } from "../conversation-view";
import { FileChangesPanel } from "../FileChangesPanel";
import { TeamStatusView } from "@ninide/ui-workbench";
import { SubagentPanel } from "@ninide/ui-collaboration";

type SubagentPanelProps = {
  messages: ChatMessage[];
  cwd?: string;
  onOpenSession?: (sessionId: string, cwd?: string) => void | Promise<void>;
};

export type ChatViewScrollStageProps = {
  scrollRef: React.RefObject<HTMLDivElement | null>;
  sessionTitle?: string;
  readOnlySubagent: boolean;
  fileChangesOpen: boolean;
  subagentsOpen: boolean;
  teamsOpen: boolean;
  timeline: readonly TimelineNode[];
  renderNode: (args: { node: TimelineNode; index: number }) => ReactNode;
  sessionId?: string;
  streaming: boolean;
  useVirtualList: boolean;
  messages: readonly ChatMessage[];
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
  const hasMessages = props.messages.length > 0;
  const SubagentPanelResolved = props.SubagentPanelImpl ?? SubagentPanel;
  return (
    <div className="chatview__scroll" ref={props.scrollRef as unknown as React.Ref<HTMLDivElement>}>
      <div className="chatview__inner">
        {hasMessages && props.sessionTitle && (
          <h1 className="chatview__title" title={props.sessionTitle}>
            {props.sessionTitle}
          </h1>
        )}
        {props.readOnlySubagent && (
          <div className="subagent-readonly-banner" role="status">
            单次子代理仅支持查看历史记录
          </div>
        )}
        {props.fileChangesOpen && (
          <FileChangesPanel messages={[...props.messages]} />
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
        {null}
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
      {null}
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
  );
}
