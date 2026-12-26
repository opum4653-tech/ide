/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useState } from "react";
import { Check, ChevronDown, FileText, MessageSquarePlus, RefreshCw, Send, X } from "lucide-react";
import { Button, DropdownMenu } from "@app/primitives";
import {
  brainArtifactDisplayTitle,
  classifyBrainDocument,
  isBrainArtifactPath,
  ninsorAgentApprovePlan,
  ninsorAgentRevisePlan,
} from "@app/contract/ninsorAgentClient";
import { useSessionStore } from "@app/state/sessionStore";
import { useWorkspaceTabsStore, type WorkspaceEditorTab } from "./workspaceTabsController";

interface ArtifactPlanBarProps {
  tab: WorkspaceEditorTab;
  cwd?: string;
  onClose?: () => void;
  onToast?: (msg: string) => void;
}

export function ArtifactPlanBar({
  tab,
  cwd,
  onClose,
  onToast,
}: ArtifactPlanBarProps) {
  const sessionId = useSessionStore((s) => s.sessionId);
  const proposal = useSessionStore((s) => (s.sessionId ? s.planProposals[s.sessionId] : undefined));
  const updatePlanProposalStatus = useSessionStore((s) => s.updatePlanProposalStatus);
  const refreshOpenFiles = useWorkspaceTabsStore((s) => s.refreshOpenFiles);
  const setActiveTab = useWorkspaceTabsStore((s) => s.setActiveTab);

  const [menuOpen, setMenuOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState<"proceed" | "review" | null>(null);

  const isBrainDoc = Boolean(tab.isBrainArtifact) || isBrainArtifactPath(tab.path) || proposal?.planFilePath === tab.path;
  if (!isBrainDoc || tab.kind !== "file") return null;

  const docKind = classifyBrainDocument(tab.path);
  const displayTitle = brainArtifactDisplayTitle(tab.path, tab.title);
  const isApproved = docKind === "plan" && proposal?.status === "approved";

  const handleProceed = useCallback(async () => {
    if (!sessionId || busy) return;
    setBusy("proceed");
    try {
      await ninsorAgentApprovePlan(sessionId, proposal?.planId);
      updatePlanProposalStatus(sessionId, "approved");
      setActiveTab(null);
      onToast?.("Plan approved — starting implementation");
    } catch (err) {
      onToast?.(`Failed to start plan: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(null);
    }
  }, [sessionId, busy, proposal?.planId, updatePlanProposalStatus, setActiveTab, onToast]);

  const handleSubmitReview = useCallback(async () => {
    const trimmed = comment.trim();
    if (!sessionId || !trimmed || busy) return;
    setBusy("review");
    try {
      await ninsorAgentRevisePlan(sessionId, trimmed, proposal?.planId);
      updatePlanProposalStatus(sessionId, "revision_requested");
      setComment("");
      setReviewOpen(false);
      setActiveTab(null);
      onToast?.("Review feedback sent to agent");
    } catch (err) {
      onToast?.(`Review submit failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(null);
    }
  }, [comment, sessionId, busy, proposal?.planId, updatePlanProposalStatus, setActiveTab, onToast]);

  return (
    <div className="artifact-plan-bar" data-testid="artifact-plan-bar">
      <div className="artifact-plan-bar__row">
        <div className="artifact-plan-bar__meta">
          <FileText size={14} strokeWidth={1.75} aria-hidden="true" />
          <span className="artifact-plan-bar__title">{displayTitle}</span>
          {isApproved && (
            <span className="artifact-plan-bar__status">
              <Check size={12} strokeWidth={2} aria-hidden="true" />
              <span>Approved</span>
            </span>
          )}
        </div>

        <div className="artifact-plan-bar__actions">
          <DropdownMenu
            open={menuOpen}
            onOpenChange={setMenuOpen}
            onClose={() => setMenuOpen(false)}
            align="right"
            className="ninide-dropdown"
            ariaLabel="Artifact review actions"
            trigger={
              <button
                type="button"
                className="workspace-editor-pane__btn"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((prev) => !prev)}
                data-testid="artifact-plan-review-trigger"
              >
                <span>Review</span>
                <ChevronDown size={13} strokeWidth={1.75} aria-hidden="true" />
              </button>
            }
          >
            <button
              type="button"
              role="menuitem"
              className="ninide-dropdown__item"
              onClick={() => {
                setMenuOpen(false);
                setReviewOpen((prev) => !prev);
              }}
              data-testid="artifact-plan-review-comment"
            >
              <MessageSquarePlus size={14} strokeWidth={1.75} aria-hidden="true" />
              <span>Add review comment</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="ninide-dropdown__item"
              onClick={() => {
                setMenuOpen(false);
                void refreshOpenFiles([tab.path], cwd);
              }}
            >
              <RefreshCw size={14} strokeWidth={1.75} aria-hidden="true" />
              <span>Refresh</span>
            </button>
          </DropdownMenu>

          {docKind === "plan" && sessionId && (
            <Button
              variant="primary"
              size="sm"
              type="button"
              disabled={busy !== null}
              onClick={() => void handleProceed()}
              data-testid="artifact-plan-proceed"
            >
              <Check size={13} strokeWidth={2} aria-hidden="true" />
              <span>{busy === "proceed" ? "Proceeding…" : "Proceed"}</span>
            </Button>
          )}
          {onClose && (
            <button
              type="button"
              className="session-review-panel__close"
              onClick={onClose}
              aria-label={`Close ${displayTitle}`}
              title={`Close ${displayTitle}`}
              data-testid="workspace-editor-close"
            >
              <X size={14} strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {reviewOpen && (
        <div className="artifact-plan-bar__review-box" data-testid="artifact-plan-review-box">
          <input
            type="text"
            className="artifact-plan-bar__input"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void handleSubmitReview();
              } else if (e.key === "Escape") {
                setReviewOpen(false);
              }
            }}
            placeholder="Request changes or add feedback on this plan…"
            aria-label="Plan review comment"
          />
          <Button
            variant="primary"
            size="sm"
            type="button"
            disabled={!comment.trim() || busy !== null}
            onClick={() => void handleSubmitReview()}
            data-testid="artifact-plan-review-submit"
          >
            <Send size={12} strokeWidth={1.75} aria-hidden="true" />
            <span>Submit</span>
          </Button>
          <button
            type="button"
            className="artifact-plan-bar__dismiss"
            onClick={() => setReviewOpen(false)}
            aria-label="Cancel review comment"
            title="Cancel"
          >
            <X size={13} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
