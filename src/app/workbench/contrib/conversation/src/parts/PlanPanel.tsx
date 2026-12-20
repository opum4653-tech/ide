/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useRef, useState } from "react";
import { localize } from "@app/nls";
import { useSessionStore } from "@app/ui-state/session-store";
import type { PlanEntry, PlanEntryPriority, PlanEntryStatus } from "@app/shared-types";
import {
  reorderPlan,
  addPlanEntry,
  cycleEntryStatus,
} from "@app/ui-contract/plan-utils";
import { ArrowUp, Check, ChevronDown, Clock, ListTodo, Loader2, Plus, Trash2, X } from "lucide-react";
import { useLocale } from "@app/ui-locale/client";

const STATUS_LABEL: Record<PlanEntryStatus, string> = {
  pending: "Pending",
  in_progress: "In Progress",
  completed: "Completed",
};

const PRIORITY_LABEL: Record<PlanEntryPriority, string> = {
  high: "High",
  medium: "Medium",
  low: "Low",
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
      onToast?.(localize("automation.plan.noSendEntry", "No active chat session available to toggle plan mode"));
      return;
    }
    onSend(planMode ? "/plan disable" : "/plan enable");
    onToast?.(localize("automation.plan.commandSent", "Sent /plan command; plan mode state follows agent feedback"));
  }, [onSend, planMode, onToast]);

  const handleApprove = useCallback(() => {
    if (!onSend) return;
    onSend(localize("automation.plan.approvePrompt", "Please execute the plan above."));
    onToast?.(localize("automation.plan.approvedToast", "Plan approved; starting execution"));
  }, [onSend, onToast]);

  const handleReject = useCallback(() => {
    if (!onSend) return;
    onSend(localize("automation.plan.rejectPrompt", "I am not satisfied with this plan; please revise it."));
    onToast?.(localize("automation.plan.rejectedToast", "Plan rejected"));
  }, [onSend, onToast]);

  const handleSkip = useCallback(
    (idx: number) => {
      if (!plan) return;
      const entries = plan.entries.map((e, i) =>
        i === idx ? { ...e, status: "completed" as PlanEntryStatus } : e
      );
      setPlan({ ...plan, entries });
      onToast?.(localize("automation.plan.skippedToast", "Skipped #{0}", idx + 1));
    },
    [plan, setPlan, onToast],
  );

  const handleDeleteEntry = useCallback(
    (idx: number) => {
      if (!plan) return;
      const entries = plan.entries.filter((_, i) => i !== idx);
      setPlan({ ...plan, entries });
      onToast?.(localize("automation.plan.deletedToast", "Deleted #{0}", idx + 1));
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
    onToast?.(localize("automation.plan.stepAddedToast", "Added step"));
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
        <ListTodo size={28} color="var(--wb-text-tertiary)" aria-hidden="true" />
        <p>{localize("automation.plan.enabledTitle", "Plan Mode Enabled")}</p>
        <p className="plan-panel__hint">
          {localize("automation.plan.enabledHint", "Send a task and the agent will draft a plan before executing.")}
        </p>
        <button className="plan-panel__mode-btn" onClick={handleTogglePlanMode}>
          {localize("automation.plan.exitMode", "Exit Plan Mode")}
        </button>
      </div>
    );
  }

  if (!plan || plan.entries.length === 0) {
    return (
      <div className="plan-panel plan-panel--empty">
        <ListTodo size={28} color="var(--wb-text-tertiary)" aria-hidden="true" />
        <p>{localize("automation.plan.emptyTitle", "No Task Plan")}</p>
        <p className="plan-panel__hint">
          {localize("automation.plan.emptyHint", "A plan is created automatically when working on complex tasks.")}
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
          <ListTodo size={14} aria-hidden="true" /> {localize("automation.plan.title", "Execution Plan")}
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
            title={planMode ? localize("automation.plan.exitMode", "Exit Plan Mode") : localize("automation.plan.enterMode", "Enter Plan Mode")}
          >
            {localize("automation.plan.modeLabel", "Plan Mode")}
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
          <Loader2 size={14} aria-hidden="true" /> {localize("automation.plan.inProgressCount", "{0} in progress", inProgress)}
        </div>
      )}

      {null}
      {awaitingApproval && (
        <div className="plan-panel__approval">
          <button className="plan-panel__approve-btn" onClick={handleApprove}>
            <Check size={14} aria-hidden="true" /> {localize("automation.plan.approve", "Approve & Execute")}
          </button>
          <button className="plan-panel__reject-btn" onClick={handleReject}>
            <X size={14} aria-hidden="true" /> {localize("automation.plan.replan", "Revise Plan")}
          </button>
        </div>
      )}

      {null}
      {allDone && (
        <div className="plan-panel__done-banner">
          <Check size={14} aria-hidden="true" /> {localize("automation.plan.allDone", "All tasks completed")}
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
          placeholder={localize("automation.plan.addPlaceholder", "Add a new step…")}
          aria-label={localize("automation.plan.addStep", "Add step")}
        />
        <button
          className="plan-panel__add-btn"
          onClick={handleAddStep}
          disabled={!newStep.trim()}
          title={localize("automation.plan.addStep", "Add step")}
        >
          <Plus size={14} aria-hidden="true" /> {localize("automation.common.add", "Add")}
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
          <Check size={14} aria-hidden="true" />
        ) : entry.status === "in_progress" ? (
          <Loader2 size={14} aria-hidden="true" />
        ) : (
          <Clock size={14} aria-hidden="true" />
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
              {localize("automation.common.save", "Save")}
            </button>
          </div>
        ) : (
          <div
            className="plan-panel__row-content"
            onDoubleClick={onStartEdit}
            title={localize("automation.plan.doubleClickEdit", "Double-click to edit")}
          >
            {entry.content}
          </div>
        )}
        <div className="plan-panel__row-meta">
          <button
            type="button"
            className="plan-panel__row-priority plan-panel__row-priority--clickable"
            onClick={onCyclePriority}
            title={localize("automation.plan.cyclePriority", "Click to cycle priority")}
          >
            {PRIORITY_LABEL[entry.priority]}
          </button>
          <button
            type="button"
            className="plan-panel__row-status plan-panel__row-status--clickable"
            onClick={onCycleStatus}
            title={localize("automation.plan.cycleStatus", "Click to cycle status")}
          >
            {STATUS_LABEL[entry.status]}
          </button>
          {elapsed !== undefined && (
            <span className="plan-panel__row-elapsed">
              <Clock size={14} aria-hidden="true" /> {formatElapsed(elapsed)}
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
          title={localize("automation.common.moveUp", "Move up")}
          aria-label={localize("automation.common.moveUp", "Move up")}
        >
          <ArrowUp size={14} aria-hidden="true" />
        </button>
        <button
          className="plan-panel__row-action"
          onClick={onMoveDown}
          disabled={index === total - 1}
          title={localize("automation.common.moveDown", "Move down")}
          aria-label={localize("automation.common.moveDown", "Move down")}
        >
          <ChevronDown size={14} aria-hidden="true" />
        </button>
        {entry.status === "pending" && (
          <button
            className="plan-panel__row-action"
            onClick={onSkip}
            title={localize("automation.plan.skipTask", "Skip this task")}
          >
            {localize("automation.plan.skip", "Skip")}
          </button>
        )}
        <button
          className="plan-panel__row-action plan-panel__row-action--danger"
          onClick={onDelete}
          title={localize("automation.plan.deleteTask", "Delete this task")}
        >
          <Trash2 size={14} aria-hidden="true" />
        </button>
      </div>
    </li>
  );
}
