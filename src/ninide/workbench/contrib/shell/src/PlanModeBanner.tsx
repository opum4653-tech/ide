/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo } from "react";
import { CheckIcon, CloseIcon, TaskListIcon } from "@ninide/ui-primitives/icons";
import type { Plan, PlanEntry, PlanEntryStatus } from "@ninide/shared-types";

interface PlanModeBannerProps {
  plan: Plan | null | undefined;
   
  visible: boolean;
  onExit?: () => void;

  onApproveStep?: (stepIdx: number) => void;
  onRejectStep?: (stepIdx: number) => void;
  onToast?: (msg: string) => void;
}

export const PlanModeBanner = memo(function PlanModeBanner({
  plan,
  visible,
  onExit,
  onApproveStep,
  onRejectStep,
  onToast,
}: PlanModeBannerProps) {
  if (!visible) return null;

  const steps: PlanEntry[] = plan?.entries ?? [];
  const completed = steps.filter((s) => s.status === "completed").length;
  const total = steps.length;

  return (
    <div className="plan-banner" role="region" aria-label="计划模式">
      <div className="plan-banner__head">
        <span className="plan-banner__icon" aria-hidden="true">
          <TaskListIcon size="sm" />
        </span>
        <span className="plan-banner__title">计划模式</span>
        {total > 0 && (
          <span className="plan-banner__progress">
            {completed}/{total} 已完成
          </span>
        )}
        {onExit && (
          <button
            type="button"
            className="plan-banner__exit"
            onClick={() => {
              onExit();
              onToast?.("已退出计划模式");
            }}
            aria-label="退出计划模式"
            title="退出计划模式"
          >
            <CloseIcon size="sm" />
          </button>
        )}
      </div>
      {total > 0 && (
        <ol className="plan-banner__steps">
          {steps.map((step, idx) => {
            const status: PlanEntryStatus = step.status ?? "pending";
            return (
              <li
                key={idx}
                className={"plan-banner__step plan-banner__step--" + status}
              >
                <span className="plan-banner__step-mark" aria-hidden="true">
                  {status === "completed" ? (
                    <CheckIcon size={10} strokeWidth={3} />
                  ) : status === "in_progress" ? (
                    "…"
                  ) : (
                    "○"
                  )}
                </span>
                <span className="plan-banner__step-title">{step.content}</span>
                {status === "pending" && (onApproveStep || onRejectStep) && (
                  <span className="plan-banner__step-actions">
                    {onApproveStep && (
                      <button
                        type="button"
                        className="plan-banner__step-btn"
                        onClick={() => onApproveStep(idx)}
                        title="批准"
                      >
                        批准
                      </button>
                    )}
                    {onRejectStep && (
                      <button
                        type="button"
                        className="plan-banner__step-btn plan-banner__step-btn--reject"
                        onClick={() => onRejectStep(idx)}
                        title="驳回"
                      >
                        驳回
                      </button>
                    )}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
});
