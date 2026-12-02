/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useState } from "react";
import { ChevronDown, ShieldAlert, HelpCircle, Check, X, Clock3 } from "lucide-react";
import { useQuestionStore } from "@ninide/ui-state/question-store";
import {
  usePermissionStore,
  selectPermissionForSession,
} from "@ninide/ui-state/permission-store";
import { piResolvePermission } from "@ninide/ui-contract/pi-client";
import { PermissionInlineCard } from "@ninide/ui-dialogs";
import { QuestionInlineCard } from "../components/QuestionInlineCard";

export type InlineApprovalHintProps = {
  sessionId: string | null;
  onToast?: (msg: string) => void;
};

function InlineApprovalHintInner({ sessionId, onToast }: InlineApprovalHintProps) {
   
  const permissionCount = usePermissionStore((s) => {
    if (!sessionId) return 0;
    return s.queues[sessionId]?.length ?? 0;
  });
  const questionCount = useQuestionStore((s) => {
    if (!sessionId) return 0;
    return s.queues[sessionId]?.length ?? 0;
  });

  const headPermission = usePermissionStore(selectPermissionForSession(sessionId));
  const dismissPermission = usePermissionStore((s) => s.dismiss);
  const total = permissionCount + questionCount;
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);

  if (!sessionId || total === 0) return null;

  const labelParts: string[] = [];
  if (permissionCount > 0) labelParts.push(`${permissionCount} permission${permissionCount === 1 ? "" : "s"} pending`);
  if (questionCount > 0) labelParts.push(`${questionCount} question${questionCount === 1 ? "" : "s"}`);
  const summary = labelParts.join(" · ");

  async function resolveHead(cancelled: boolean, optionKind: "allow" | "deny") {
    if (!headPermission || busy) return;
    setBusy(true);
    const { requestId, sessionId: reqSid, options: perms } = headPermission;
    dismissPermission(requestId, reqSid);
    try {
      const opt = perms.find((o) => o.kind === (cancelled ? optionKind === "deny" ? "deny" : optionKind : optionKind));
      const optionId = opt?.optionId ?? (optionKind === "deny" ? perms.find((o) => o.kind === "deny")?.optionId : perms.find((o) => o.kind === "allow")?.optionId);
      await piResolvePermission(requestId, { optionId, cancelled });
      onToast?.(cancelled ? "Permission denied." : "Permission granted.");
    } catch (err) {
      console.error("inline approval quick action failed", err);
      onToast?.("Action failed. Open the full approval card to continue.");
    } finally {
      setBusy(false);
    }
  }

  const hasPermissions = permissionCount > 0 && !!headPermission;
  const severity = permissionCount > 0 ? "permission" : "question";

  return (
    <div
      className={
        "msg__approval-hint" +
        (expanded ? " msg__approval-hint--expanded" : "") +
        " msg__approval-hint--" +
        severity
      }
      data-testid="msg-approval-hint"
      data-permission-count={permissionCount}
      data-question-count={questionCount}
      data-severity={severity}
    >
      <button
        type="button"
        className="msg__approval-hint-toggle"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        aria-label={`Expand pending approvals (${total} items)`}
      >
        {permissionCount > 0 ? (
          <ShieldAlert size={12} strokeWidth={2} className="msg__approval-hint-icon" />
        ) : (
          <HelpCircle size={12} strokeWidth={2} className="msg__approval-hint-icon" />
        )}
        <span className="msg__approval-hint-summary">{summary}</span>
        <ChevronDown
          size={12}
          strokeWidth={2}
          className={"msg__approval-hint-chevron" + (expanded ? " msg__approval-hint-chevron--open" : "")}
        />
      </button>
      {null}
      <div className="msg__approval-hint-actions" data-testid="msg-approval-hint-actions">
        <button
          type="button"
          className="msg__approval-hint-action msg__approval-hint-action--allow"
          onClick={(e) => {
            e.stopPropagation();
            void resolveHead(false, "allow");
          }}
          disabled={!hasPermissions || busy}
          title={hasPermissions ? "Allow this permission" : "No permission requests in the queue"}
          aria-label="Allow"
          data-testid="msg-approval-hint-allow"
        >
          <Check size={12} strokeWidth={2.25} />
          <span>Allow</span>
        </button>
        <button
          type="button"
          className="msg__approval-hint-action msg__approval-hint-action--deny"
          onClick={(e) => {
            e.stopPropagation();
            void resolveHead(true, "deny");
          }}
          disabled={!hasPermissions || busy}
          title={hasPermissions ? "Deny this permission" : "No permission requests in the queue"}
          aria-label="Deny"
          data-testid="msg-approval-hint-deny"
        >
          <X size={12} strokeWidth={2.25} />
          <span>Deny</span>
        </button>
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
          <PermissionInlineCard sessionId={sessionId} />
          <QuestionInlineCard sessionId={sessionId} />
        </div>
      )}
    </div>
  );
}

export const InlineApprovalHint = memo(InlineApprovalHintInner);
