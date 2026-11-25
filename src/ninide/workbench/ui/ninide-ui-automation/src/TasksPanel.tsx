 








import { useCallback, useEffect, useState } from "react";
import {
  TaskListIcon,
  DeleteIcon,
  RefreshCwIcon,
  CheckIcon,
} from "@ninide/ui-primitives/icons";
import { Skeleton } from "@ninide/ui-primitives";
import { taskKill, tasksList } from "@/lib/agent/pi-client";
import type { RunningTask } from "@ninide/shared-types";

export interface TasksPanelProps {
   

  refreshSignal?: number;
  onToast?: (msg: string) => void;
}

export function TasksPanel({ refreshSignal, onToast }: TasksPanelProps) {
  const [tasks, setTasks] = useState<RunningTask[]>([]);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setTasks(await tasksList());
    } catch {
       
      setTasks([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload, refreshSignal]);

  const handleKill = useCallback(
    async (taskId: string) => {
      try {
        await taskKill(taskId);
        onToast?.("已终止任务");
        reload();
      } catch (e) {
        onToast?.(`终止失败：${String(e).replace(/^Error:\s*/, "")}`);
      }
    },
    [onToast, reload],
  );

  if (tasks.length === 0 && !loading) {
    return null;  
  }

  return (
    <div className="tasks-panel">
      <div className="tasks-panel__header">
        <h3 className="tasks-panel__title">
          <TaskListIcon size="sm" /> 运行中任务 ({tasks.length})
        </h3>
        <button
          className="tasks-panel__refresh"
          onClick={reload}
          disabled={loading}
          title="刷新"
        >
          <RefreshCwIcon size="sm" />
        </button>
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
              title="终止"
            >
              <DeleteIcon size="sm" />
            </button>
          </li>
        ))}
        {loading && (
          <li className="tasks-panel__loading" role="status" aria-busy="true">
            <Skeleton count={3} height={28} />
          </li>
        )}
      </ul>
    </div>
  );
}
