/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";
import { Check, ChevronDown, ChevronRight, FileText, MessageSquarePlus, X } from "lucide-react";
import { ninsorAgentApprovePlan, ninsorAgentRejectPlan, ninsorAgentRevisePlan } from "@app/contract/ninsorAgentClient";
import { useSessionStore } from "@app/state/sessionStore";
import { useThemeSnapshot } from "@app/theme/client";
import { ConversationMarkdown } from "../components/conversationSlots";

function openPathInEditor(path: string): void {
  window.dispatchEvent(new CustomEvent("app:open-file", { detail: { path } }));
}

export interface PlanProposalCardProps {
  sessionId: string | null;
}

const STATUS_LABEL = {
  awaiting_approval: "Ready for Review",
  approved: "Approved & Executing",
  revision_requested: "Revising Plan",
  rejected: "Dismissed",
} as const;

export function PlanProposalCard({ sessionId }: PlanProposalCardProps) {
  const proposal = useSessionStore((s) => (sessionId ? s.planProposals[sessionId] : undefined));
  const setPlanProposal = useSessionStore((s) => s.setPlanProposal);
  const updatePlanProposalStatus = useSessionStore((s) => s.updatePlanProposalStatus);
  const setPlanMode = useSessionStore((s) => s.setPlanMode);
  const currentTheme = useThemeSnapshot((s) => s.current());

  const [collapsed, setCollapsed] = useState(false);
  const [revising, setRevising] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!sessionId || !proposal || proposal.status === "rejected") return null;

  const isPending = proposal.status === "awaiting_approval";

  const handleProceed = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      updatePlanProposalStatus(sessionId, "approved");
      setPlanMode(false);
      await ninsorAgentApprovePlan(sessionId, proposal.planId);
    } catch (err) {
      updatePlanProposalStatus(sessionId, "awaiting_approval");
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSendRevision = async () => {
    const trimmed = feedback.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError(null);
    try {
      updatePlanProposalStatus(sessionId, "revision_requested");
      setRevising(false);
      setFeedback("");
      await ninsorAgentRevisePlan(sessionId, trimmed, proposal.planId);
    } catch (err) {
      updatePlanProposalStatus(sessionId, "awaiting_approval");
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleReject = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await ninsorAgentRejectPlan(sessionId, proposal.planId);
      updatePlanProposalStatus(sessionId, "rejected");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="plan-proposal-card" data-testid="plan-proposal-card">
      <div className="plan-proposal-card__header">
        <button
          type="button"
          className="plan-proposal-card__toggle"
          onClick={() => setCollapsed((v) => !v)}
          aria-expanded={!collapsed}
        >
          {collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
          <span className="plan-proposal-card__title">{proposal.title}</span>
        </button>

        <div className="plan-proposal-card__meta">
          {proposal.affectedFiles.length > 0 && (
            <span className="plan-proposal-card__files-count">
              {proposal.affectedFiles.length} {proposal.affectedFiles.length === 1 ? "file" : "files"}
            </span>
          )}
          <span className={`plan-proposal-card__status plan-proposal-card__status--${proposal.status}`}>
            {STATUS_LABEL[proposal.status]}
          </span>
          {proposal.planFilePath && (
            <button
              type="button"
              className="plan-proposal-card__icon-btn"
              title="Open plan file in editor"
              aria-label="Open plan file in editor"
              onClick={() => openPathInEditor(proposal.planFilePath!)}
            >
              <FileText size={13} />
            </button>
          )}
          {!isPending && (
            <button
              type="button"
              className="plan-proposal-card__icon-btn"
              title="Close plan card"
              aria-label="Close plan card"
              onClick={() => setPlanProposal(sessionId, null)}
            >
              <X size={13} />
            </button>
          )}
        </div>
      </div>

      {!collapsed && (
        <div className="plan-proposal-card__body">
          <div className="plan-proposal-card__markdown">
            <ConversationMarkdown
              text={proposal.markdown}
              streaming={false}
              complete={true}
              markdownTheme="loose"
              theme={(currentTheme as "light" | "dark") ?? "light"}
            />
          </div>

          {proposal.affectedFiles.length > 0 && (
            <div className="plan-proposal-card__files">
              {proposal.affectedFiles.map((filePath) => (
                <button
                  key={filePath}
                  type="button"
                  className="plan-proposal-card__file-chip"
                  onClick={() => openPathInEditor(filePath)}
                  title={filePath}
                >
                  {filePath.split(/[/\\]/).pop() ?? filePath}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="plan-proposal-card__error" role="alert">
          {error}
        </div>
      )}

      {revising && isPending && (
        <div className="plan-proposal-card__revise-box">
          <textarea
            className="request-modal__input request-modal__input--multiline"
            rows={2}
            placeholder="Describe what to change in this plan..."
            value={feedback}
            disabled={busy}
            autoFocus
            onChange={(e) => setFeedback(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void handleSendRevision();
              } else if (e.key === "Escape") {
                setRevising(false);
              }
            }}
          />
          <div className="plan-proposal-card__revise-actions">
            <button type="button" className="btn btn--ghost" onClick={() => setRevising(false)} disabled={busy}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => void handleSendRevision()}
              disabled={busy || !feedback.trim()}
            >
              Update Plan
            </button>
          </div>
        </div>
      )}

      {isPending && (
        <div className="plan-proposal-card__footer">
          <button
            type="button"
            className="btn btn--ghost"
            onClick={() => void handleReject()}
            disabled={busy}
          >
            Dismiss
          </button>
          <button
            type="button"
            className="btn btn--ghost"
            onClick={() => setRevising((v) => !v)}
            disabled={busy}
          >
            <MessageSquarePlus size={13} />
            <span>Request Changes</span>
          </button>
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => void handleProceed()}
            disabled={busy}
            data-testid="plan-proposal-proceed"
          >
            <Check size={13} />
            <span>{busy ? "Starting..." : "Proceed"}</span>
          </button>
        </div>
      )}
    </div>
  );
}
