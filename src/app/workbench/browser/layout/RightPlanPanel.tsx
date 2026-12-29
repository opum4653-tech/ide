/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CheckCircle2, Circle, Sparkles } from "lucide-react";
import { Spinner, WorkbenchWatermark } from "@app/primitives";
import { useEffect, useMemo } from "react";
import { useSessionStore } from "@app/state/sessionStore";
import type { RightToolMenuItem } from "./rightSidebarController";

export function RightPlanPanel({
  onMenuItemsChange,
}: {
  onMenuItemsChange?: (items: readonly RightToolMenuItem[]) => void;
}) {
  const streaming = useSessionStore((s) => s.streaming);
  const plan = useSessionStore((s) => s.plan);
  const sessionId = useSessionStore((s) => s.sessionId);
  const planProposal = useSessionStore((s) =>
    sessionId ? s.planProposals[sessionId] : undefined,
  );

  const steps = useMemo(() => {
    if (plan?.entries && plan.entries.length > 0) {
      return plan.entries.map((entry, idx) => ({
        id: `plan-${idx}-${entry.content.slice(0, 20)}`,
        name: entry.content,
        status:
          entry.status === "in_progress"
            ? ("running" as const)
            : entry.status === "completed"
              ? ("done" as const)
              : ("pending" as const),
        summary: entry.priority ? `priority: ${entry.priority}` : "",
        durationMs: undefined as number | undefined,
      }));
    }

    if (planProposal && planProposal.status !== "rejected" && planProposal.steps.length > 0) {
      return planProposal.steps.map((step, idx) => ({
        id: `proposal-${idx}-${step.content.slice(0, 20)}`,
        name: step.content,
        status:
          step.status === "in_progress"
            ? ("running" as const)
            : step.status === "completed"
              ? ("done" as const)
              : ("pending" as const),
        summary: planProposal.title,
        durationMs: undefined as number | undefined,
      }));
    }

    return [];
  }, [plan, planProposal]);

  const doneCount = steps.filter((s) => s.status === "done").length;
  const pct = steps.length > 0 ? Math.round((doneCount / steps.length) * 100) : 0;

  useEffect(() => {
    if (!onMenuItemsChange) return;
    onMenuItemsChange([
      {
        id: "draft-plan",
        label: "Draft a Plan in Chat",
        onSelect: () => {
          window.dispatchEvent(
            new CustomEvent("app:insert-composer-text", {
              detail: { text: "Create a step-by-step execution plan before making changes: " },
            }),
          );
        },
      },
    ]);
  }, [onMenuItemsChange]);

  return (
    <div className="right-panel-section" data-testid="right-plan-panel">
      <div className="right-panel-section__head">
        <span>
          {planProposal && planProposal.status !== "rejected"
            ? `${planProposal.title} (${doneCount}/${steps.length})`
            : `Execution Plan (${doneCount}/${steps.length})`}
        </span>
        {streaming && <span className="right-panel-badge right-panel-badge--busy">Live</span>}
      </div>

      {steps.length > 0 && (
        <div className="right-plan-progress" aria-label={`Plan progress ${pct}%`}>
          <div className="right-plan-progress__fill" style={{ width: `${pct}%` }} />
        </div>
      )}

      {steps.length === 0 ? (
        <WorkbenchWatermark
          surface="sidebar"
          compact
          subtitle="No active execution plan for this session yet."
          action={
            <button
              type="button"
              className="right-panel-cta"
              onClick={() => {
                window.dispatchEvent(
                  new CustomEvent("app:insert-composer-text", {
                    detail: { text: "Create a step-by-step execution plan before making changes: " },
                  }),
                );
              }}
            >
              <Sparkles size={13} />
              <span>Draft a Plan in Chat</span>
            </button>
          }
        />
      ) : (
        <ul className="right-plan-list">
          {steps.map((step) => (
            <li key={step.id} className="right-plan-item">
              <span className="right-plan-item__icon" aria-hidden="true">
                {step.status === "running" ? (
                  <Spinner size={14} label="Step running" />
                ) : step.status === "done" ? (
                  <CheckCircle2 size={14} />
                ) : (
                  <Circle size={14} />
                )}
              </span>
              <div className="right-plan-item__body">
                <div className="right-plan-item__name">
                  <span>{step.name}</span>
                  {typeof step.durationMs === "number" && (
                    <span className="right-plan-item__dur">
                      {(step.durationMs / 1000).toFixed(1)}s
                    </span>
                  )}
                </div>
                {step.summary && (
                  <div className="right-plan-item__summary" title={step.summary}>
                    {step.summary}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
