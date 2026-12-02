/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from "@ninide/nls";

export type WorkflowStepKind = "trigger" | "action" | "condition" | "output";

export interface WorkflowStep {
  id: string;
  title: string;
  kind: WorkflowStepKind;
  description?: string;
}

export interface WorkflowCanvasProps {
  steps: WorkflowStep[];
  activeId?: string;
  onSelect?: (id: string) => void;
  onMove?: (id: string, direction: "up" | "down") => void;
  className?: string;
}

export function workflowStepLabel(kind: WorkflowStepKind): string {
  switch (kind) {
    case "trigger":
      return localize("automation.workflow.kind.trigger", "Trigger");
    case "action":
      return localize("automation.workflow.kind.action", "Action");
    case "condition":
      return localize("automation.workflow.kind.condition", "Condition");
    case "output":
      return localize("automation.workflow.kind.output", "Output");
    default:
      return kind;
  }
}

export function WorkflowCanvas({ steps, activeId, onSelect, onMove, className }: WorkflowCanvasProps) {
  if (steps.length === 0) return null;

  return (
    <div
      className={"workflow-canvas" + (className ? ` ${className}` : "")}
      role="list"
      aria-label={localize("automation.workflow.ariaLabel", "Workflow steps")}
      data-testid="workflow-canvas"
    >
      {steps.map((step, index) => {
        const active = step.id === activeId;
        const first = index === 0;
        const last = index === steps.length - 1;
        return (
          <div key={step.id} className="workflow-canvas__step" role="listitem">
            {!first && <div className="workflow-canvas__connector" aria-hidden="true" />}
            <div
              className={"workflow-canvas__node" + (active ? " workflow-canvas__node--active" : "")}
              data-testid={`workflow-node-${step.id}`}
            >
              <button
                type="button"
                className="workflow-canvas__node-main"
                onClick={() => onSelect?.(step.id)}
                title={step.description ?? step.title}
              >
                <span className={`workflow-canvas__kind workflow-canvas__kind--${step.kind}`}>
                  {workflowStepLabel(step.kind)}
                </span>
                <span className="workflow-canvas__title">{step.title}</span>
              </button>
              <div className="workflow-canvas__controls">
                <button
                  type="button"
                  className="workflow-canvas__move"
                  disabled={first}
                  aria-label={localize("automation.common.moveUp", "Move up")}
                  onClick={() => onMove?.(step.id, "up")}
                  data-testid={`workflow-move-up-${step.id}`}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className="workflow-canvas__move"
                  disabled={last}
                  aria-label={localize("automation.common.moveDown", "Move down")}
                  onClick={() => onMove?.(step.id, "down")}
                  data-testid={`workflow-move-down-${step.id}`}
                >
                  ↓
                </button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
