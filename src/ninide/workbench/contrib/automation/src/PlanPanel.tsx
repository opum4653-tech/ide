/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useRef, useState } from "react";
import { useSessionStore } from "@ninide/ui-state/session-store";
import type { PlanEntry, PlanEntryPriority, PlanEntryStatus } from "@ninide/shared-types";
import {
  reorderPlan,
  addPlanEntry,
  cycleEntryStatus,
} from "@ninide/ui-contract/plan-utils";
import { useLocale } from "@ninide/ui-locale/client";
import {
  CheckIcon,
  ClockIcon,
  LoaderIcon,
  TaskListIcon,
  DeleteIcon,
  ArrowUpIcon,
  ChevronDownIcon,
  AddIcon,
  XCloseIcon,
} from "@ninide/ui-primitives/icons";

const STATUS_LABEL: Record<PlanEntryStatus, string> = {
  pending: "待处理",
  in_progress: "进行中",
  completed: "已完成",
};

const PRIORITY_LABEL: Record<PlanEntryPriority, string> = {
  high: "高",
  medium: "中",
  low: "低",
};

const PRIORITY_CYCLE: PlanEntryPriority[] = ["high", "medium", "low"];

export interface PlanPanelProps {
  sessionId?: string;
  onSend?: (text: string) => void;
  onToast?: (msg: string) => void;
}

export function PlanPanel({ onSend, onToast }: PlanPanelProps) {
  const plan = useSessionStore((s) => s.plan);
  const planMode = useSessionStore((s) => s.planMode);
  const setPlanRaw = useSessionStore((s) => s.setPlan);
  const setPlan: typeof setPlanRaw = useCallback(
    (next) => {
      setLocalDirty(true);
      setPlanRaw(next);
    },
    [setPlanRaw],
  );

  const locale = useLocale();

  const [localDirty, setLocalDirty] = useState(false);
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [editText, setEditText] = useState("");
  const [elapsed, setElapsed] = useState<Record<number, number>>({});
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
   
  const startTimesRef = useRef<Record<number, number>>({});

  useEffect(() => {
    if (!plan) return;
    const hasActive = plan.entries.some((e) => e.status === "in_progress");
    if (hasActive && !timerRef.current) {
      timerRef.current = setInterval(() => {
        const now = Date.now();
        const next: Record<number, number> = {};
        plan.entries.forEach((e, i) => {
          if (e.status === "in_progress") {
            if (!startTimesRef.current[i]) startTimesRef.current[i] = now;
            next[i] = Math.round((now - startTimesRef.current[i]) / 1000);
          }
        });
        setElapsed(next);
      }, 1000);
    } else if (!hasActive && timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
      setElapsed({});
    }
    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [plan]);

  useEffect(() => {
    startTimesRef.current = {};
    setElapsed({});
  }, [plan?.entries.length]);

  const handleTogglePlanMode = useCallback(() => {
    if (!onSend) {
      onToast?.("当前界面没有可发送指令的会话入口，无法切换计划模式");
      return;
    }
    onSend(planMode ? "/plan disable" : "/plan enable");
    onToast?.("已发送 /plan 指令，计划模式状态以 pi 的回报为准");
  }, [onSend, planMode, onToast]);

  const handleApprove = useCallback(() => {
    if (!onSend) return;
    onSend("请执行以上计划。");
    onToast?.("已批准计划，开始执行");
  }, [onSend, onToast]);

  const handleReject = useCallback(() => {
    if (!onSend) return;
    onSend("我不满意这个计划，请重新规划。");
    onToast?.("已拒绝计划");
  }, [onSend, onToast]);

  const handleSkip = useCallback(
    (idx: number) => {
      if (!plan) return;
      const entries = plan.entries.map((e, i) =>
        i === idx ? { ...e, status: "completed" as PlanEntryStatus } : e
      );
      setPlan({ ...plan, entries });
      onToast?.(`已跳过 #${idx + 1}`);
    },
    [plan, setPlan, onToast],
  );

  const handleDeleteEntry = useCallback(
    (idx: number) => {
      if (!plan) return;
      const entries = plan.entries.filter((_, i) => i !== idx);
      setPlan({ ...plan, entries });
      onToast?.(`已删除 #${idx + 1}`);
    },
    [plan, setPlan, onToast],
  );

  const handleMove = useCallback(
    (idx: number, dir: -1 | 1) => {
      if (!plan) return;
      setPlan(reorderPlan(plan, idx, idx + dir));
    },
    [plan, setPlan],
  );
  const handleCycleStatus = useCallback(
    (idx: number) => {
      if (!plan) return;
      setPlan(cycleEntryStatus(plan, idx));
    },
    [plan, setPlan],
  );
  const [newStep, setNewStep] = useState("");
  const handleAddStep = useCallback(() => {
    if (!plan || !newStep.trim()) return;
    setPlan(addPlanEntry(plan, newStep));
    setNewStep("");
    onToast?.("已新增步骤");
  }, [plan, newStep, setPlan, onToast]);

  const handleCyclePriority = useCallback(
    (idx: number) => {
      if (!plan) return;
      const entries = plan.entries.map((e, i) => {
        if (i !== idx) return e;
        const cur = PRIORITY_CYCLE.indexOf(e.priority);
        const next = PRIORITY_CYCLE[(cur + 1) % PRIORITY_CYCLE.length];
        return { ...e, priority: next };
      });
      setPlan({ ...plan, entries });
    },
    [plan, setPlan],
  );

  const handleSaveEdit = useCallback(
    (idx: number) => {
      if (!plan || !editText.trim()) {
        setEditingIdx(null);
        return;
      }
      const entries = plan.entries.map((e, i) =>
        i === idx ? { ...e, content: editText.trim() } : e
      );
      setPlan({ ...plan, entries });
      setEditingIdx(null);
    },
    [plan, editText, setPlan],
  );

  const syncToPi = useCallback(() => {
    if (!onSend || !plan) return;
    const lines = plan.entries.map((entry) => {
      const box = entry.status === "completed" ? "[x]" : "[ ]";
      return `- ${box} ${entry.content}`;
    });
    onSend(`/plan set ${lines.join("\n")}`);
    setLocalDirty(false);
    onToast?.(locale.t("plan.synced"));
  }, [onSend, plan, locale, onToast]);

  if (planMode && (!plan || plan.entries.length === 0)) {
    return (
      <div className="plan-panel plan-panel--empty">
        <TaskListIcon size="xl" color="var(--wb-text-tertiary)" />
        <p>计划模式已开启</p>
        <p className="plan-panel__hint">
          发送一个任务，pi 会先制定计划再执行。
        </p>
        <button className="plan-panel__mode-btn" onClick={handleTogglePlanMode}>
          退出计划模式
        </button>
      </div>
    );
  }

  if (!plan || plan.entries.length === 0) {
    return (
      <div className="plan-panel plan-panel--empty">
        <TaskListIcon size="xl" color="var(--wb-text-tertiary)" />
        <p>暂无任务计划</p>
        <p className="plan-panel__hint">
          pi 在处理复杂任务时会自动制定计划。
        </p>
      </div>
    );
  }

  const completed = plan.entries.filter((e) => e.status === "completed").length;
  const inProgress = plan.entries.filter((e) => e.status === "in_progress").length;
  const total = plan.entries.length;
  const progressPct = total > 0 ? Math.round((completed / total) * 100) : 0;
  const allDone = completed === total;
   
  const awaitingApproval = planMode && inProgress === 0 && completed === 0;

  return (
    <div className="plan-panel">
      <div className="plan-panel__header">
        <h3 className="plan-panel__title">
          <TaskListIcon size="sm" /> 执行计划
        </h3>
        <div className="plan-panel__header-actions">
          {localDirty && (
            <button
              type="button"
              className="plan-panel__sync-btn"
              onClick={syncToPi}
              title={locale.t("plan.localDirty")}
            >
              {locale.t("plan.syncToPi")}
            </button>
          )}
          <span className="plan-panel__progress-text">
            {completed}/{total}
          </span>
          <button
            className={`plan-panel__mode-toggle ${planMode ? "plan-panel__mode-toggle--active" : ""}`}
            onClick={handleTogglePlanMode}
            title={planMode ? "退出计划模式" : "进入计划模式"}
          >
            计划模式
          </button>
        </div>
      </div>

      {null}
      <div className="plan-panel__progress-bar">
        <div
          className="plan-panel__progress-fill"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {null}
      {inProgress > 0 && (
        <div className="plan-panel__active-hint">
          <LoaderIcon size="sm" /> {inProgress} 项进行中
        </div>
      )}

      {null}
      {awaitingApproval && (
        <div className="plan-panel__approval">
          <button className="plan-panel__approve-btn" onClick={handleApprove}>
            <CheckIcon size="sm" /> 批准执行
          </button>
          <button className="plan-panel__reject-btn" onClick={handleReject}>
            <XCloseIcon size="sm" /> 重新规划
          </button>
        </div>
      )}

      {null}
      {allDone && (
        <div className="plan-panel__done-banner">
          <CheckIcon size="sm" /> 所有任务已完成
        </div>
      )}

      {null}
      <ul className="plan-panel__list">
        {plan.entries.map((entry, idx) => (
          <PlanRow
            key={idx}
            entry={entry}
            index={idx}
            total={plan.entries.length}
            elapsed={elapsed[idx]}
            editing={editingIdx === idx}
            editText={editText}
            onEditTextChange={setEditText}
            onStartEdit={() => {
              setEditingIdx(idx);
              setEditText(entry.content);
            }}
            onSaveEdit={() => handleSaveEdit(idx)}
            onCancelEdit={() => setEditingIdx(null)}
            onSkip={() => handleSkip(idx)}
            onDelete={() => handleDeleteEntry(idx)}
            onCyclePriority={() => handleCyclePriority(idx)}
            onMoveUp={() => handleMove(idx, -1)}
            onMoveDown={() => handleMove(idx, 1)}
            onCycleStatus={() => handleCycleStatus(idx)}
          />
        ))}
      </ul>

      {null}
      <div className="plan-panel__add">
        <input
          className="plan-panel__add-input"
          value={newStep}
          onChange={(e) => setNewStep(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") handleAddStep();
          }}
          placeholder="新增一个步骤…"
          aria-label="新增步骤"
        />
        <button
          className="plan-panel__add-btn"
          onClick={handleAddStep}
          disabled={!newStep.trim()}
          title="新增步骤"
        >
          <AddIcon size="sm" /> 添加
        </button>
      </div>
    </div>
  );
}

interface PlanRowProps {
  entry: PlanEntry;
  index: number;
  total: number;
  elapsed?: number;
  editing: boolean;
  editText: string;
  onEditTextChange: (v: string) => void;
  onStartEdit: () => void;
  onSaveEdit: () => void;
  onCancelEdit: () => void;
  onSkip: () => void;
  onDelete: () => void;
  onCyclePriority: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onCycleStatus: () => void;
}

function PlanRow({
  entry,
  index,
  total,
  elapsed,
  editing,
  editText,
  onEditTextChange,
  onStartEdit,
  onSaveEdit,
  onCancelEdit,
  onSkip,
  onDelete,
  onCyclePriority,
  onMoveUp,
  onMoveDown,
  onCycleStatus,
}: PlanRowProps) {
  const formatElapsed = (s: number) => {
    if (s < 60) return `${s}s`;
    const m = Math.floor(s / 60);
    return `${m}m ${s % 60}s`;
  };

  return (
    <li
      className={`plan-panel__row plan-panel__row--${entry.status} plan-panel__row--prio-${entry.priority}`}
    >
      <div className="plan-panel__row-icon">
        {entry.status === "completed" ? (
          <CheckIcon size="sm" />
        ) : entry.status === "in_progress" ? (
          <LoaderIcon size="sm" />
        ) : (
          <ClockIcon size="sm" />
        )}
      </div>
      <div className="plan-panel__row-body">
        {editing ? (
          <div className="plan-panel__row-edit">
            <input
              className="plan-panel__row-edit-input"
              value={editText}
              onChange={(e) => onEditTextChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") onSaveEdit();
                if (e.key === "Escape") onCancelEdit();
              }}
              autoFocus
            />
            <button className="plan-panel__row-edit-save" onClick={onSaveEdit}>
              保存
            </button>
          </div>
        ) : (
          <div
            className="plan-panel__row-content"
            onDoubleClick={onStartEdit}
            title="双击编辑"
          >
            {entry.content}
          </div>
        )}
        <div className="plan-panel__row-meta">
          <button
            type="button"
            className="plan-panel__row-priority plan-panel__row-priority--clickable"
            onClick={onCyclePriority}
            title="点击切换优先级"
          >
            {PRIORITY_LABEL[entry.priority]}
          </button>
          <button
            type="button"
            className="plan-panel__row-status plan-panel__row-status--clickable"
            onClick={onCycleStatus}
            title="点击切换状态"
          >
            {STATUS_LABEL[entry.status]}
          </button>
          {elapsed !== undefined && (
            <span className="plan-panel__row-elapsed">
              <ClockIcon size="sm" /> {formatElapsed(elapsed)}
            </span>
          )}
          <span className="plan-panel__row-index">#{index + 1}</span>
        </div>
      </div>
      {null}
      <div className="plan-panel__row-actions">
        <button
          className="plan-panel__row-action"
          onClick={onMoveUp}
          disabled={index === 0}
          title="上移"
          aria-label="上移"
        >
          <ArrowUpIcon size="sm" />
        </button>
        <button
          className="plan-panel__row-action"
          onClick={onMoveDown}
          disabled={index === total - 1}
          title="下移"
          aria-label="下移"
        >
          <ChevronDownIcon size="sm" />
        </button>
        {entry.status === "pending" && (
          <button
            className="plan-panel__row-action"
            onClick={onSkip}
            title="跳过此任务"
          >
            跳过
          </button>
        )}
        <button
          className="plan-panel__row-action plan-panel__row-action--danger"
          onClick={onDelete}
          title="删除此任务"
        >
          <DeleteIcon size="sm" />
        </button>
      </div>
    </li>
  );
}
