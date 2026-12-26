/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useEffect, useState } from "react";
import { Check, ExternalLink, FileText, ListChecks, ScrollText } from "lucide-react";
import { Button } from "@app/primitives";
import {
  listBrainArtifacts,
  ninsorAgentApprovePlan,
  type BrainArtifactSummary,
} from "@app/contract/ninsorAgentClient";
import { useSessionStore } from "@app/state/sessionStore";

export interface BrainArtifactCardProps {
  sessionId?: string | null;
  onToast?: (msg: string) => void;
}

function openBrainFile(path: string): void {
  window.dispatchEvent(new CustomEvent("app:open-file", { detail: { path } }));
}

function ArtifactKindIcon({ kind }: { kind: BrainArtifactSummary["kind"] }) {
  if (kind === "plan") return <FileText size={14} strokeWidth={1.75} aria-hidden="true" />;
  if (kind === "task") return <ListChecks size={14} strokeWidth={1.75} aria-hidden="true" />;
  return <ScrollText size={14} strokeWidth={1.75} aria-hidden="true" />;
}

function BrainArtifactCardInner({ sessionId, onToast }: BrainArtifactCardProps) {
  const artifactVersion = useSessionStore((s) => s.artifactVersion);
  const taskVersion = useSessionStore((s) => s.taskVersion);
  const proposal = useSessionStore((s) => (sessionId ? s.planProposals[sessionId] : undefined));
  const updatePlanProposalStatus = useSessionStore((s) => s.updatePlanProposalStatus);
  const [artifacts, setArtifacts] = useState<BrainArtifactSummary[]>([]);
  const [proceedBusy, setProceedBusy] = useState(false);

  useEffect(() => {
    if (!sessionId) {
      setArtifacts([]);
      return;
    }
    let cancelled = false;
    void listBrainArtifacts(sessionId)
      .then((items) => {
        if (!cancelled) setArtifacts(items);
      })
      .catch(() => {
        if (!cancelled) setArtifacts([]);
      });
    return () => {
      cancelled = true;
    };
  }, [sessionId, artifactVersion, taskVersion, proposal?.updatedAt, proposal?.status]);

  if (!sessionId || artifacts.length === 0) return null;

  const visible = artifacts.filter((a) => a.kind === "plan" || a.kind === "walkthrough" || a.kind === "task");
  const list = visible.length > 0 ? visible : artifacts.slice(0, 3);

  return (
    <div className="brain-artifact-card" data-testid="brain-artifact-card">
      {list.map((art) => {
        const showProceed = art.kind === "plan" && proposal?.status !== "approved";
        return (
          <div key={art.path} className="brain-artifact-card__row" data-testid={`brain-artifact-item-${art.kind}`}>
            <button
              type="button"
              className="brain-artifact-card__open"
              onClick={() => openBrainFile(art.path)}
              title={`Open ${art.name}`}
            >
              <span className="brain-artifact-card__icon">
                <ArtifactKindIcon kind={art.kind} />
              </span>
              <span className="brain-artifact-card__info">
                <span className="brain-artifact-card__title">{art.title}</span>
                <span className="brain-artifact-card__file">
                  {art.kind === "plan"
                    ? "Plan"
                    : art.kind === "task"
                      ? "Tasks"
                      : art.kind === "walkthrough"
                        ? "Walkthrough"
                        : art.name}
                </span>
              </span>
            </button>
            <div className="brain-artifact-card__actions">
              <Button
                variant="secondary"
                size="sm"
                type="button"
                onClick={() => openBrainFile(art.path)}
                title={`Review ${art.name}`}
                data-testid={`brain-artifact-review-${art.kind}`}
              >
                <ExternalLink size={12} strokeWidth={1.75} aria-hidden="true" />
                <span>{art.kind === "plan" ? "Review" : "Open"}</span>
              </Button>
              {showProceed && (
                <Button
                  variant="primary"
                  size="sm"
                  type="button"
                  disabled={proceedBusy}
                  onClick={() => {
                    if (proceedBusy) return;
                    setProceedBusy(true);
                    void ninsorAgentApprovePlan(sessionId, proposal?.planId)
                      .then(() => {
                        updatePlanProposalStatus(sessionId, "approved");
                        onToast?.("Plan approved — executing");
                      })
                      .catch((err) => {
                        onToast?.(`Failed to proceed: ${err instanceof Error ? err.message : String(err)}`);
                      })
                      .finally(() => setProceedBusy(false));
                  }}
                  data-testid="brain-artifact-proceed"
                >
                  <Check size={12} strokeWidth={2} aria-hidden="true" />
                  <span>{proceedBusy ? "Proceeding…" : "Proceed"}</span>
                </Button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export const BrainArtifactCard = memo(BrainArtifactCardInner);
