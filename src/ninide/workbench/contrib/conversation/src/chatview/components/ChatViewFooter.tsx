/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ReactNode } from "react";
import { PermissionInlineCard } from "@ninide/ui-dialogs";
import { ConversationApprovals } from "../../components/conversationApprovals";
import { ConversationComposer } from "../../components/conversationSlots";
import { PiReloadFailureBanner } from "../../components/PiReloadFailureBanner";
import { QuestionInlineCard } from "../../components/QuestionInlineCard";
import { QueuedMessages } from "../../composer/components/QueuedMessages";
import { Composer, type ComposerProps } from "../../components/Composer";
import { FileChangesComposerBar } from "../../parts/FileChangesComposerBar";
import type { ChatMessage } from "@ninide/ui-state/session-store";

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
  messages?: readonly ChatMessage[];
  onRewound?: () => void;
  onOpenFileChanges?: () => void;
  onToast?: (message: string) => void;
};

export function ChatViewFooter(props: ChatViewFooterProps) {
  const composerFallback = props.composerFallback ?? (
    <Composer {...props.composerProps} />
  );
  return (
    <div className="chatview__footer">
      <PermissionInlineCard sessionId={props.sessionId} />
      <QuestionInlineCard sessionId={props.sessionId} />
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
      <PiReloadFailureBanner />
      {props.sessionId && !props.readOnlySubagent && (
        <QueuedMessages sessionId={props.sessionId} onSendNow={props.onSend} />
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
