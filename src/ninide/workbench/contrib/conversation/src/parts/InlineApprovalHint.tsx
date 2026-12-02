/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useState } from "react";
import { ChevronDown, HelpCircle, Clock3 } from "lucide-react";
import { useQuestionStore } from "@ninide/ui-state/question-store";
import { QuestionInlineCard } from "../components/QuestionInlineCard";

export type InlineApprovalHintProps = {
  sessionId: string | null;
  onToast?: (msg: string) => void;
};

/**
 * Renders inline clarification question hints only.
 * Tool/command permissions are rendered exclusively via the clean Copilot-style
 * `PermissionInlineCard` / `UnifiedChatCard` (`Allow ▾` | `Deny`) without duplicate banners.
 */
function InlineApprovalHintInner({ sessionId }: InlineApprovalHintProps) {
  const questionCount = useQuestionStore((s) => {
    if (!sessionId) return 0;
    return s.queues[sessionId]?.length ?? 0;
  });

  const [expanded, setExpanded] = useState(false);

  if (!sessionId || questionCount === 0) return null;

  const summary = `${questionCount} question${questionCount === 1 ? "" : "s"}`;

  return (
    <div
      className={
        "msg__approval-hint" +
        (expanded ? " msg__approval-hint--expanded" : "") +
        " msg__approval-hint--question"
      }
      data-testid="msg-approval-hint"
      data-permission-count={0}
      data-question-count={questionCount}
      data-severity="question"
    >
      <button
        type="button"
        className="msg__approval-hint-toggle"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        aria-label={`Expand pending questions (${questionCount} items)`}
      >
        <HelpCircle size={12} strokeWidth={2} className="msg__approval-hint-icon" />
        <span className="msg__approval-hint-summary">{summary}</span>
        <ChevronDown
          size={12}
          strokeWidth={2}
          className={"msg__approval-hint-chevron" + (expanded ? " msg__approval-hint-chevron--open" : "")}
        />
      </button>
      <div className="msg__approval-hint-actions" data-testid="msg-approval-hint-actions">
        <button
          type="button"
          className="msg__approval-hint-action msg__approval-hint-action--defer"
          onClick={(e) => {
            e.stopPropagation();
            setExpanded(false);
          }}
          title="Collapse and handle later"
          aria-label="Later"
          data-testid="msg-approval-hint-defer"
        >
          <Clock3 size={12} strokeWidth={2} />
          <span>Later</span>
        </button>
      </div>
      {expanded && (
        <div className="msg__approval-hint-body">
          <QuestionInlineCard sessionId={sessionId} />
        </div>
      )}
    </div>
  );
}

export const InlineApprovalHint = memo(InlineApprovalHintInner);
