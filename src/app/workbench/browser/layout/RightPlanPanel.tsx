/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CheckCircle2, Circle, Sparkles, XCircle } from "lucide-react";
import { Spinner } from "@app/ui-primitives";
import { useMemo } from "react";
import { useSessionStore } from "@app/ui-state/session-store";

export function RightPlanPanel() {
  const messages = useSessionStore((s) => s.messages);
  const streaming = useSessionStore((s) => s.streaming);
  const plan = useSessionStore((s) => s.plan);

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

    const out: Array<{
      id: string;
      name: string;
      status: "running" | "done" | "error" | "pending";
      summary: string;
      durationMs?: number;
    }> = [];
    for (const msg of messages) {
      for (const part of msg.parts ?? []) {
        if (part.kind !== "tool_call") continue;
        const tc = part.toolCall;
        const status =
          tc.status === "in_progress" ? "running" : tc.status === "failed" ? "error" : "done";
        const argObj =
          tc.rawInput && typeof tc.rawInput === "object"
            ? (tc.rawInput as Record<string, unknown>)
            : null;
        const argSummary = argObj
          ? Object.entries(argObj)
              .slice(0, 2)
              .map(([k, v]) => `${k}: ${String(v).slice(0, 36)}`)
              .join(", ")
          : "";
        const durationMs =
          typeof tc.startedAt === "number" && typeof tc.completedAt === "number"
            ? Math.max(0, tc.completedAt - tc.startedAt)
            : undefined;
        out.push({
          id: tc.toolCallId,
          name: tc.title || tc.kind,
          status,
          summary: argSummary,
          durationMs,
        });
      }
    }
    return out.slice(-40);
  }, [messages, plan]);

  const doneCount = steps.filter((s) => s.status === "done").length;
  const pct = steps.length > 0 ? Math.round((doneCount / steps.length) * 100) : 0;

  return (
    <div className="right-panel-section" data-testid="right-plan-panel">
      <div className="right-panel-section__head">
        <span>
          Execution Steps ({doneCount}/{steps.length})
        </span>
        {streaming && <span className="right-panel-badge right-panel-badge--busy">Live</span>}
      </div>

      {steps.length > 0 && (
        <div className="right-plan-progress" aria-label={`Plan progress ${pct}%`}>
          <div className="right-plan-progress__fill" style={{ width: `${pct}%` }} />
        </div>
      )}

      {steps.length === 0 ? (
        <div className="app__right-sidebar-empty">
          Send a task in chat to track live tool calls, reasoning steps, and progress here.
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
        </div>
      ) : (
        <ul className="right-plan-list">
          {steps.map((step) => (
            <li key={step.id} className="right-plan-item">
              <span className="right-plan-item__icon" aria-hidden="true">
                {step.status === "running" ? (
                  <Spinner size={14} label="Step running" />
                ) : step.status === "done" ? (
                  <CheckCircle2 size={14} />
                ) : step.status === "error" ? (
                  <XCircle size={14} />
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
