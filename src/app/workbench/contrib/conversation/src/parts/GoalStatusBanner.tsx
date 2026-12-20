/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useEffect } from "react";
import { Square, Target } from "lucide-react";
import { listen } from "@app/platform/electron-api";
import { useSessionSignalStore } from "../controller/sessionSignalStore";

export interface GoalStatusBannerProps {
  sessionId: string | null;
  onStopGoal?: () => void;
}

interface GoalEventPayload {
  type?: string;
  sessionId?: string;
  goal?: {
    objective?: string;
    status?: string;
    runsUsed?: number;
    maxRuns?: number;
  } | null;
}

function GoalStatusBannerInner({ sessionId, onStopGoal }: GoalStatusBannerProps) {
  const goal = useSessionSignalStore((s) => (sessionId ? s.goals[sessionId] : undefined));
  const setGoal = useSessionSignalStore((s) => s.setGoal);

  useEffect(() => {
    let disposed = false;
    let stop: (() => void) | undefined;
    void listen<GoalEventPayload>("app://agent-event", (ev) => {
      if (disposed) return;
      const p = ev?.payload;
      if (!p || p.type !== "brain:goal-update" || !p.sessionId) return;
      const g = p.goal;
      if (!g || !g.objective) {
        setGoal(p.sessionId, undefined);
        return;
      }
      const normalizedStatus =
        g.status === "completed" || g.status === "paused" || g.status === "failed"
          ? g.status
          : "active";
      setGoal(p.sessionId, {
        objective: g.objective,
        status: normalizedStatus,
        ...(typeof g.runsUsed === "number" ? { runsUsed: g.runsUsed } : {}),
        ...(typeof g.maxRuns === "number" ? { maxRuns: g.maxRuns } : {}),
        updatedAt: Date.now(),
      });
    })
      .then((unlisten) => {
        if (disposed) unlisten();
        else stop = unlisten;
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      stop?.();
    };
  }, [setGoal]);

  if (!sessionId || !goal || goal.status !== "active") return null;

  return (
    <div className="goal-status-banner" role="status" data-testid="goal-status-banner">
      <div className="goal-status-banner__info">
        <Target size={14} strokeWidth={1.85} aria-hidden="true" />
        <span className="goal-status-banner__tag">Goal Active</span>
        <span className="goal-status-banner__objective" title={goal.objective}>
          {goal.objective}
        </span>
        {typeof goal.runsUsed === "number" && (
          <span className="goal-status-banner__progress">
            {goal.runsUsed}
            {typeof goal.maxRuns === "number" ? `/${goal.maxRuns}` : ""} runs
          </span>
        )}
      </div>
      {onStopGoal && (
        <button
          type="button"
          className="goal-status-banner__stop"
          onClick={() => {
            onStopGoal();
            setGoal(sessionId, { ...goal, status: "paused", updatedAt: Date.now() });
          }}
          title="Stop active goal"
          data-testid="goal-status-stop"
        >
          <Square size={11} strokeWidth={2} aria-hidden="true" />
          <span>Stop</span>
        </button>
      )}
    </div>
  );
}

export const GoalStatusBanner = memo(GoalStatusBannerInner);
