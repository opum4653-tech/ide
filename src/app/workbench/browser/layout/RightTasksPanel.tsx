/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useState } from "react";
import { Check, GitFork, Plus, Trash2, XCircle } from "lucide-react";
import { Spinner } from "@app/primitives";
import { invoke } from "@app/platform/electronApi";
import { useSessionsStore } from "@/stores/sessionsStore";
import { TasksPanel } from "@/components/shared/TasksPanel";
import { useSessionStore } from "@app/state/sessionStore";
import { useLiveStatusStore } from "@app/state/liveStatusStore";
import { useSubagentStore } from "@app/state/subagentStore";
import type { RightToolMenuItem } from "./rightSidebarController";

interface TaskItem {
  id: string;
  content: string;
  status: string;
}

interface WorktreeItem {
  path: string;
  head: string;
  branch: string;
  isMain: boolean;
}

export function RightTasksPanel({
  cwd,
  onSelectWorkspace,
  onMenuItemsChange,
}: {
  cwd?: string;
  onSelectWorkspace?: (cwd: string) => void;
  onMenuItemsChange?: (items: readonly RightToolMenuItem[]) => void;
}) {
  const sessionId = useSessionsStore((s) => s.currentSessionId);
  const taskVersion = useSessionStore((s) => s.taskVersion);
  const gitVersion = useLiveStatusStore((s) => s.gitVersion);
  const bySession = useSubagentStore((s) => s.bySession);
  const clearFinished = useSubagentStore((s) => s.clearFinished);

  const subagents = sessionId ? Object.values(bySession[sessionId] ?? {}) : [];

  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [newTask, setNewTask] = useState("");
  const [worktrees, setWorktrees] = useState<WorktreeItem[]>([]);
  const [wtName, setWtName] = useState("");
  const [busyWt, setBusyWt] = useState(false);

  const loadTasks = useCallback(async () => {
    if (!sessionId) {
      setTasks([]);
      return;
    }
    try {
      const list = await invoke<TaskItem[]>("tasks:list", { sessionId });
      setTasks(Array.isArray(list) ? list : []);
    } catch {
      setTasks([]);
    }
  }, [sessionId]);

  const loadWorktrees = useCallback(async () => {
    if (!cwd) {
      setWorktrees([]);
      return;
    }
    try {
      const res = await invoke<{ worktrees?: WorktreeItem[] }>("git:worktrees", { cwd });
      setWorktrees(res?.worktrees ?? []);
    } catch {
      setWorktrees([]);
    }
  }, [cwd]);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks, taskVersion]);

  useEffect(() => {
    void loadWorktrees();
  }, [loadWorktrees, gitVersion]);

  useEffect(() => {
    if (!onMenuItemsChange) return;
    const items: RightToolMenuItem[] = [
      {
        id: "refresh-tasks",
        label: "Refresh tasks & worktrees",
        onSelect: () => {
          void loadTasks();
          void loadWorktrees();
        },
      },
    ];
    if (sessionId && subagents.length > 0) {
      items.push({
        id: "clear-finished-subagents",
        label: "Clear finished subagents",
        separatorBefore: true,
        onSelect: () => clearFinished(sessionId),
      });
    }
    onMenuItemsChange(items);
  }, [clearFinished, loadTasks, loadWorktrees, onMenuItemsChange, sessionId, subagents.length]);

  const handleAddTask = async () => {
    if (!sessionId || !newTask.trim()) return;
    const title = newTask.trim();
    setNewTask("");
    await invoke("tasks:add", { sessionId, title }).catch(() => undefined);
    void loadTasks();
  };

  const toggleTask = async (task: TaskItem) => {
    if (!sessionId) return;
    const nextStatus = task.status === "completed" ? "pending" : "completed";
    await invoke("tasks:update", { sessionId, id: task.id, patch: { status: nextStatus } }).catch(
      () => undefined,
    );
    void loadTasks();
  };

  const deleteTask = async (id: string) => {
    if (!sessionId) return;
    await invoke("tasks:delete", { sessionId, id }).catch(() => undefined);
    void loadTasks();
  };

  const handleAddWorktree = async () => {
    if (!cwd || !wtName.trim()) return;
    setBusyWt(true);
    try {
      await invoke("git:worktree-add", { cwd, name: wtName.trim() });
      setWtName("");
      await loadWorktrees();
    } finally {
      setBusyWt(false);
    }
  };

  const handleRemoveWorktree = async (wtPath: string) => {
    if (!cwd) return;
    setBusyWt(true);
    try {
      await invoke("git:worktree-remove", { cwd, path: wtPath });
      await loadWorktrees();
    } finally {
      setBusyWt(false);
    }
  };

  return (
    <div className="right-panel-section" data-testid="right-tasks-panel">
      <div className="right-panel-section__head">
        <span>Parallel Subagents ({subagents.length})</span>
      </div>

      {subagents.length === 0 ? (
        <div className="right-panel-muted">No active subagent branches in this session.</div>
      ) : (
        <ul className="right-subagent-tree">
          {subagents.map((sa) => (
            <li key={sa.id} className="right-subagent-node">
              <div className="right-subagent-node__row">
                {sa.status === "running" ? (
                  <Spinner size={13} label="Subagent running" />
                ) : sa.status === "error" ? (
                  <XCircle size={13} />
                ) : (
                  <Check size={13} />
                )}
                <span className="right-subagent-node__title" title={sa.description}>
                  {sa.description || sa.subagentType || sa.id}
                </span>
              </div>
              <div className="right-subagent-node__meta">
                <span>{sa.status}</span>
                {typeof sa.toolCallCount === "number" && <span>· {sa.toolCallCount} tools</span>}
                {typeof sa.tokensUsed === "number" && <span>· {sa.tokensUsed} tok</span>}
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="right-panel-divider" />
      <div className="right-panel-section__head">
        <span>Session Tasks ({tasks.length})</span>
      </div>

      {sessionId ? (
        <>
          <div className="right-task-input-row">
            <input
              type="text"
              className="right-panel-input right-panel-input--pill"
              placeholder="Add task checklist item…"
              value={newTask}
              onChange={(e) => setNewTask(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleAddTask();
              }}
            />
            <button
              type="button"
              className="right-panel-icon-btn"
              onClick={() => void handleAddTask()}
              aria-label="Add task"
            >
              <Plus size={14} />
            </button>
          </div>
          <ul className="right-task-list">
            {tasks.map((task) => {
              const done = task.status === "completed";
              return (
                <li key={task.id} className="right-task-item">
                  <button
                    type="button"
                    className={"right-task-check" + (done ? " right-task-check--done" : "")}
                    onClick={() => void toggleTask(task)}
                    aria-label={done ? "Mark pending" : "Mark completed"}
                  >
                    {done && <Check size={11} />}
                  </button>
                  <span className={"right-task-text" + (done ? " right-task-text--done" : "")}>
                    {task.content}
                  </span>
                  <button
                    type="button"
                    className="right-panel-icon-btn"
                    onClick={() => void deleteTask(task.id)}
                    aria-label="Delete task"
                  >
                    <Trash2 size={12} />
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <div className="right-panel-muted">Start a chat session to manage checklists.</div>
      )}

      <TasksPanel refreshSignal={taskVersion} />

      {cwd && (
        <>
          <div className="right-panel-divider" />
          <div className="right-panel-section__head">
            <span>Git Worktree Isolation</span>
          </div>
          <div className="right-task-input-row">
            <input
              type="text"
              className="right-panel-input right-panel-input--pill"
              placeholder="Worktree name (e.g. feat-auth)"
              value={wtName}
              disabled={busyWt}
              onChange={(e) => setWtName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleAddWorktree();
              }}
            />
            <button
              type="button"
              className="right-panel-icon-btn"
              disabled={busyWt || !wtName.trim()}
              onClick={() => void handleAddWorktree()}
              title="Create isolated Git worktree"
              aria-label="Create worktree"
            >
              <GitFork size={13} />
            </button>
          </div>
          <ul className="right-worktree-list">
            {worktrees.map((wt) => (
              <li key={wt.path} className="right-worktree-item">
                <button
                  type="button"
                  className="right-worktree-item__branch"
                  onClick={() => onSelectWorkspace?.(wt.path)}
                  title={`Switch workspace to ${wt.path}`}
                >
                  <GitFork size={12} />
                  <span>{wt.branch}</span>
                  {wt.isMain && <span className="right-panel-badge">main</span>}
                </button>
                {!wt.isMain && (
                  <button
                    type="button"
                    className="right-panel-icon-btn"
                    disabled={busyWt}
                    onClick={() => void handleRemoveWorktree(wt.path)}
                    title="Remove isolated worktree"
                    aria-label="Remove worktree"
                  >
                    <Trash2 size={12} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
