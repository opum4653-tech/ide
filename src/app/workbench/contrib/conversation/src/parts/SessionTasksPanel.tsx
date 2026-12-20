/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useState } from "react";
import { Check, Clock, ListTodo, Loader2, Trash2 } from "lucide-react";
import { Skeleton } from "@app/ui-primitives";
import type { SessionTask } from "@app/shared-types";
import {
  tasksAddForSession,
  tasksClearCompleted,
  tasksDeleteForSession,
  tasksListForSession,
  tasksUpdateForSession,
} from "@app/ui-contract/pi-client";
import { useLocale } from "@app/ui-locale/client";
import { useSessionStore } from "@app/ui-state/session-store";

const STATUS_ORDER = ["pending", "in_progress", "completed"] as const;
type TaskStatus = (typeof STATUS_ORDER)[number];

const STATUS_KEY: Record<TaskStatus, string> = {
  pending: "tasks.status.pending",
  in_progress: "tasks.status.in_progress",
  completed: "tasks.status.completed",
};

const STATUS_ICON: Record<TaskStatus, React.ReactNode> = {
  pending: <Clock size={14} aria-hidden="true" />,
  in_progress: <Loader2 size={14} aria-hidden="true" />,
  completed: <Check size={14} aria-hidden="true" />,
};

function nextStatus(status: string): TaskStatus {
  const idx = STATUS_ORDER.indexOf(status as TaskStatus);
  return STATUS_ORDER[(idx + 1) % STATUS_ORDER.length] ?? "pending";
}

export interface SessionTasksPanelProps {
  sessionId?: string;
  onToast?: (msg: string) => void;
}

function useStatusLabel() {
  const locale = useLocale();
  return (status: TaskStatus) => locale.t(STATUS_KEY[status]);
}

export function SessionTasksPanel({ sessionId, onToast }: SessionTasksPanelProps) {
  const locale = useLocale();
  const statusLabel = useStatusLabel();
  const taskVersion = useSessionStore((s) => s.taskVersion);
  const [tasks, setTasks] = useState<SessionTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState("");

  const reload = useCallback(async () => {
    if (!sessionId) {
      setTasks([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setTasks(await tasksListForSession(sessionId));
    } catch (e) {
      onToast?.(locale.t("tasks.loadFailed", { message: String(e).replace(/^Error:\s*/, "") }));
    } finally {
      setLoading(false);
    }
  }, [sessionId, onToast, locale]);

  useEffect(() => {
    void reload();
  }, [reload, taskVersion]);

  const handleAdd = useCallback(async () => {
    const title = draft.trim();
    if (!sessionId || !title) return;
    try {
      await tasksAddForSession(sessionId, title);
      setDraft("");
      await reload();
    } catch (e) {
      onToast?.(locale.t("tasks.addFailed", { message: String(e).replace(/^Error:\s*/, "") }));
    }
  }, [sessionId, draft, reload, onToast, locale]);

  const handleCycleStatus = useCallback(
    async (task: SessionTask) => {
      if (!sessionId) return;
      try {
        await tasksUpdateForSession(sessionId, task.id, { status: nextStatus(task.status) });
        await reload();
      } catch (e) {
        onToast?.(locale.t("tasks.updateFailed", { message: String(e).replace(/^Error:\s*/, "") }));
      }
    },
    [sessionId, reload, onToast, statusLabel, locale],
  );

  const handleDelete = useCallback(
    async (task: SessionTask) => {
      if (!sessionId) return;
      try {
        await tasksDeleteForSession(sessionId, task.id);
        await reload();
      } catch (e) {
        onToast?.(locale.t("tasks.deleteFailed", { message: String(e).replace(/^Error:\s*/, "") }));
      }
    },
    [sessionId, reload, onToast, locale],
  );

  const handleClearCompleted = useCallback(async () => {
    if (!sessionId) return;
    try {
      await tasksClearCompleted(sessionId);
      await reload();
    } catch (e) {
      onToast?.(locale.t("tasks.clearFailed", { message: String(e).replace(/^Error:\s*/, "") }));
    }
  }, [sessionId, reload, onToast, locale]);

  const completed = tasks.filter((task) => task.status === "completed").length;
  const hasCompleted = completed > 0;

  if (!sessionId) {
    return (
      <div className="session-tasks session-tasks--empty">
        <ListTodo size={28} color="var(--wb-text-tertiary)" aria-hidden="true" />
        <p>{locale.t("tasks.noSession")}</p>
        <p className="session-tasks__hint">{locale.t("tasks.noSessionHint")}</p>
      </div>
    );
  }

  return (
    <div className="session-tasks">
      <div className="session-tasks__header">
        <h3 className="session-tasks__title">
          <ListTodo size={14} aria-hidden="true" /> {locale.t("tasks.title")}
        </h3>
        <div className="session-tasks__header-actions">
          <span className="session-tasks__progress-text">
            {completed}/{tasks.length}
          </span>
          {hasCompleted && (
            <button
              type="button"
              className="session-tasks__clear"
              onClick={handleClearCompleted}
              title={locale.t("tasks.clearCompleted")}
            >
              {locale.t("tasks.clearCompleted")}
            </button>
          )}
        </div>
      </div>

      {loading && tasks.length === 0 ? (
        <div className="session-tasks__hint" role="status" aria-busy="true">
          <Skeleton count={3} height={28} />
        </div>
      ) : tasks.length === 0 ? (
        <p className="session-tasks__hint">{locale.t("tasks.empty")}</p>
      ) : (
        <ul className="session-tasks__list">
          {tasks.map((task) => {
            const status = (STATUS_ORDER as readonly string[]).includes(task.status)
              ? (task.status as TaskStatus)
              : "pending";
            return (
              <li
                key={task.id}
                className={`session-tasks__row session-tasks__row--${status}`}
              >
                <button
                  type="button"
                  className={`session-tasks__status session-tasks__status--${status}`}
                  onClick={() => handleCycleStatus(task)}
                  title={locale.t("tasks.statusToggle", { content: task.content, status: statusLabel(status) })}
                  aria-label={locale.t("tasks.statusToggle", { content: task.content, status: statusLabel(status) })}
                >
                  {STATUS_ICON[status]}
                  <span>{statusLabel(status)}</span>
                </button>
                <span className="session-tasks__content" title={task.content}>
                  {task.content}
                  {Array.isArray(task.blockedBy) && task.blockedBy.length > 0 && (
                    <span className="session-tasks__blocked-by" data-testid={`task-blocked-by-${task.id}`}>
                      Blocked by: {task.blockedBy.join(", ")}
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  className="session-tasks__delete"
                  onClick={() => handleDelete(task)}
                  title={locale.t("tasks.delete")}
                  aria-label={locale.t("tasks.delete", { content: task.content })}
                >
                  <Trash2 size={14} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <div className="session-tasks__add">
        <input
          className="session-tasks__add-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void handleAdd();
          }}
          placeholder={locale.t("tasks.addPlaceholder")}
          aria-label={locale.t("tasks.addPlaceholder")}
        />
        <button
          type="button"
          className="session-tasks__add-btn"
          onClick={() => void handleAdd()}
          disabled={!draft.trim()}
          title={locale.t("tasks.add")}
        >
          {locale.t("tasks.add")}
        </button>
      </div>
    </div>
  );
}
