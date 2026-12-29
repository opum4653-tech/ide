/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/*---------------------------------------------------------------------------------------------
 *  File: src/app/workbench/ui/app-ui-automation/src/TasksPanel.tsx
 *  Role: Bottom "running tasks" surface.
 *
 *  Regression note: this panel used to paint a skeleton card on the very first
 *  frame of every mount (tasks = [], loading = true) even though `tasks_list`
 *  normally resolves in ~1 ms. On a cold start the IPC was additionally blocked
 *  behind the full agent-host init, so the card flashed or stayed stuck at the
 *  bottom of the window. The fix is twofold:
 *    1. the IPC itself no longer waits for full host readiness (main side);
 *    2. the loading skeleton is revealed only after a short grace period and the
 *       request is bounded by a timeout (renderer side).
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useRef, useState } from "react";
import { localize } from "@app/nls";
import {
  TaskListIcon,
  DeleteIcon,
  CheckIcon,
} from "@app/primitives/icons";
import { RefreshButton, Skeleton } from "@app/primitives";
import { taskKill, tasksList } from "@app/contract/ninsorAgentClient";
import type { RunningTask } from "@app/sharedTypes";

/** A fast `tasks_list` must never produce a visible card: wait before showing a skeleton. */
const LOADING_REVEAL_DELAY_MS = 250;
/** No request may keep the panel in the loading state forever. */
const TASKS_LIST_TIMEOUT_MS = 5_000;

export interface TasksPanelProps {
  refreshSignal?: number;
  onToast?: (msg: string) => void;
}

export function TasksPanel({ refreshSignal, onToast }: TasksPanelProps) {
  const [tasks, setTasks] = useState<RunningTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [showLoading, setShowLoading] = useState(false);
  const requestRef = useRef(0);
  const timersRef = useRef<number[]>([]);

  const clearTimers = useCallback(() => {
    for (const id of timersRef.current) window.clearTimeout(id);
    timersRef.current = [];
  }, []);

  const reload = useCallback(async () => {
    const request = ++requestRef.current;
    clearTimers();
    setLoading(true);
    setShowLoading(false);

    const revealTimer = window.setTimeout(() => {
      if (request === requestRef.current) setShowLoading(true);
    }, LOADING_REVEAL_DELAY_MS);
    let timeoutTimer: number | undefined;
    const timedOut = new Promise<never>((_, reject) => {
      timeoutTimer = window.setTimeout(
        () => reject(new Error("tasks_list timed out")),
        TASKS_LIST_TIMEOUT_MS,
      );
    });
    timersRef.current = timeoutTimer === undefined
      ? [revealTimer]
      : [revealTimer, timeoutTimer];

    try {
      const result = await Promise.race([tasksList(), timedOut]);
      if (request === requestRef.current) setTasks(result);
    } catch {
      // A failed or timed-out lookup is an empty list, not a permanent loading card.
      if (request === requestRef.current) setTasks([]);
    } finally {
      clearTimers();
      if (request === requestRef.current) {
        setLoading(false);
        setShowLoading(false);
      }
    }
  }, [clearTimers]);

  useEffect(() => {
    void reload();
  }, [reload, refreshSignal]);

  useEffect(() => () => {
    requestRef.current += 1;
    clearTimers();
  }, [clearTimers]);

  const handleKill = useCallback(
    async (taskId: string) => {
      try {
        await taskKill(taskId);
        onToast?.(localize("automation.tasks.terminated", "Task terminated"));
        void reload();
      } catch (e) {
        onToast?.(localize("automation.tasks.terminateFailed", "Failed to terminate task: {0}", String(e).replace(/^Error:\s*/, "")));
      }
    },
    [onToast, reload],
  );

  // Nothing to show while an empty list is being fetched quickly: the panel
  // used to flash here because `loading` started as `true`.
  if (tasks.length === 0 && !showLoading) {
    return null;
  }

  return (
    <div className="tasks-panel">
      <div className="tasks-panel__header">
        <h3 className="tasks-panel__title">
          <TaskListIcon size="sm" /> {localize("automation.tasks.runningTitle", "Running Tasks ({0})", tasks.length)}
        </h3>
        <RefreshButton
          className="tasks-panel__refresh"
          onRefresh={reload}
          loading={loading}
          iconSize="sm"
          aria-label={localize("automation.common.refresh", "Refresh")}
          title={localize("automation.common.refresh", "Refresh")}
        />
      </div>
      <ul className="tasks-panel__list">
        {tasks.map((task) => (
          <li key={task.id} className="tasks-panel__item">
            <div className="tasks-panel__item-icon">
              {task.status === "completed" ? (
                <CheckIcon size="sm" />
              ) : (
                <TaskListIcon size="sm" />
              )}
            </div>
            <div className="tasks-panel__item-body">
              <div className="tasks-panel__item-desc">
                {task.description ?? task.id}
              </div>
              <div className="tasks-panel__item-meta">
                {task.kind && <span>{task.kind}</span>}
                {task.status && <span>· {task.status}</span>}
                <span className="tasks-panel__item-id">#{task.id.slice(0, 8)}</span>
              </div>
            </div>
            <button
              className="tasks-panel__kill"
              onClick={() => handleKill(task.id)}
              title={localize("automation.tasks.terminate", "Terminate")}
            >
              <DeleteIcon size="sm" />
            </button>
          </li>
        ))}
        {showLoading && (
          <li
            className="tasks-panel__item tasks-panel__skeleton-item"
            role="status"
            aria-busy="true"
            aria-label={localize("automation.tasks.loading", "Loading tasks")}
          >
            <Skeleton
              className="tasks-panel__skeleton-icon"
              circle
              width={26}
              height={26}
            />
            <div className="tasks-panel__item-body" aria-hidden="true">
              <Skeleton width={208} height={14} borderRadius={4} />
              <Skeleton width={128} height={11} borderRadius={4} />
            </div>
            <Skeleton
              className="tasks-panel__skeleton-action"
              width={36}
              height={26}
              borderRadius={8}
            />
          </li>
        )}
      </ul>
    </div>
  );
}
