/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ReactNode } from "react";
import { PermissionInlineCard } from "@app/dialogs";
import { selectPermissionForSession, usePermissionStore } from "@app/state/permissionStore";
import { ConversationApprovals } from "../../components/conversationApprovals";
import { ConversationComposer } from "../../components/conversationSlots";
import { NinsorAgentReloadFailureBanner } from "../../components/NinsorAgentReloadFailureBanner";
import { QuestionInlineCard } from "../../components/QuestionInlineCard";
import { QueuedMessages } from "../../composer/components/QueuedMessages";
import { Composer, type ComposerProps } from "../../components/Composer";
import { FileChangesComposerBar } from "../../parts/FileChangesComposerBar";
import { GoalStatusBanner } from "../../parts/GoalStatusBanner";
import { BtwSideCard } from "../../parts/BtwSideCard";
import { SecretRequestCard } from "../../parts/SecretRequestCard";
import { EventSignalCard } from "../../parts/EventSignalCard";
import { PlanProposalCard } from "../../parts/PlanProposalCard";
import type { ChatMessage, UserContentPart } from "@app/state/sessionStore";

export type ChatViewFooterProps = {
  sessionId: string | null;
  cwd?: string;
  readOnlySubagent: boolean;
  yielded: boolean;
   
  onResume: () => void;
  onResumeAndContinue: () => void;

  pendingApprovalCount: number;
  blockedOnApproval: boolean;

  composerProps: ComposerProps;

  composerFallback?: ReactNode;
  onSend: (text: string) => void;
  onSendContent?: (content: UserContentPart[]) => void | Promise<void>;
  messages?: readonly ChatMessage[];
  onRewound?: () => void;
  onOpenFileChanges?: () => void;
  onToast?: (message: string) => void;
};

export function ChatViewFooter(props: ChatViewFooterProps) {
  const pendingPermission = usePermissionStore(selectPermissionForSession(props.sessionId));
  const pendingToolCallId =
    pendingPermission && typeof (pendingPermission as { toolCallId?: unknown }).toolCallId === "string"
      ? (pendingPermission as { toolCallId: string }).toolCallId
      : "";
  const mountedInCard = Boolean(
    pendingToolCallId &&
      props.messages?.some((m) =>
        m.parts.some(
          (p) =>
            p.kind === "tool_call" &&
            p.toolCall.status === "in_progress" &&
            p.toolCall.toolCallId === pendingToolCallId,
        ),
      ),
  );
  const composerFallback = props.composerFallback ?? (
    <Composer {...props.composerProps} />
  );
  return (
    <div className="chatview__footer">
      {!mountedInCard && <PermissionInlineCard sessionId={props.sessionId} />}
      <SecretRequestCard sessionId={props.sessionId} onToast={props.onToast} />
      <QuestionInlineCard sessionId={props.sessionId} />
      <PlanProposalCard sessionId={props.sessionId} />
      <GoalStatusBanner sessionId={props.sessionId} onStopGoal={() => props.onSend("/goal stop")} />
      <BtwSideCard sessionId={props.sessionId} />
      <EventSignalCard sessionId={props.sessionId} />
      <ConversationApprovals
        sessionId={props.sessionId ?? undefined}
        pendingCount={props.pendingApprovalCount}
        blocked={props.blockedOnApproval}
      />
      <div className="chatview__footer-tools">
        {props.yielded && (
          <div className="yield-banner" role="status">
            <span>The assistant yielded control.</span>
            <div className="yield-banner__actions">
              <button
                type="button"
                className="yield-banner__resume"
                onClick={props.onResume}
                title="Resume the assistant"
              >
                Resume
              </button>
              <button
                type="button"
                className="yield-banner__resume yield-banner__resume--primary"
                onClick={props.onResumeAndContinue}
                title="Resume and continue"
              >
                Resume and continue
              </button>
            </div>
          </div>
        )}
      </div>
      <NinsorAgentReloadFailureBanner />
      {props.sessionId && !props.readOnlySubagent && (
        <QueuedMessages
          sessionId={props.sessionId}
          onSendNow={(text, content) => {
            if (content && content.length > 0 && props.onSendContent) {
              void props.onSendContent(content);
              return;
            }
            props.onSend(text);
          }}
        />
      )}
      {props.sessionId && props.messages && (
        <FileChangesComposerBar
          sessionId={props.sessionId}
          cwd={props.cwd}
          messages={props.messages}
          onRewound={props.onRewound}
          onOpenFileChanges={props.onOpenFileChanges}
          onToast={props.onToast}
        />
      )}
      <ConversationComposer {...props.composerProps} fallback={composerFallback} />
    </div>
  );
}
