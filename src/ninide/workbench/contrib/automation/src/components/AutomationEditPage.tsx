/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale } from "@ninide/ui-locale/client";
import {
  AlarmClockIcon,
  ArchiveIcon,
  CheckBoldIcon,
  CheckIcon,
  ChevronDownIcon,
  DeleteIcon,
  ErrorCircleIcon,
  ExpertIcon,
  GlobeIcon,
  PlayIcon,
  RunningStatusIcon,
  SkillIcon,
} from "@ninide/ui-primitives/icons";
import type {
  AutomationPermissionMode,
  AutomationRunRecord,
  AutomationSchedule,
} from "@ninide/shared-types";
import type { AgentEntry, SkillInfo } from "@ninide/shared-types";
import type { WorkspaceInfo } from "@ninide/ui-contract/pi-client";
import {
  CustomSelect,
  IntervalDayChips,
  MonthdayMultiPicker,
  Segmented,
  SingleDatePicker,
  Switch,
  TimePicker,
  ValidityRangePicker,
  WeekdayMultiPicker,
} from "./controls";
import { ConnectorSelector, type ConnectorOption } from "./ConnectorSelector";
import { AutomationPermissionPicker } from "./AutomationPermissionPicker";
import {
  ALL_DAYS,
  MONTH_DAYS,
  MONTHS,
  getYearlyMaxDay,
  formatOrdinalDay,
  inferPeriodicMode,
  pad2,
  parseTimeValue,
  scheduleModeOf,
  sortMonthDays,
  sortMonths,
  sortWeekdays,
  type AutomationDraft,
  type PeriodicMode,
  type ScheduleMode,
  type WeekdayCode,
} from "../controller/scheduleUtils";

export interface ModelOption {
  id: string;
  label: string;
}

function ToolbarDropdown({
  trigger,
  children,
  disabled,
}: {
  trigger: React.ReactNode;
  children: React.ReactNode;
  disabled?: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handler = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setIsOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [isOpen]);

  return (
    <div className={`atm-chip-dropdown${isOpen ? " atm-chip-dropdown--open" : ""}`} ref={containerRef}>
      <button
        type="button"
        className="atm-prompt-chip"
        disabled={disabled}
        onClick={() => setIsOpen((v) => !v)}
      >
        {trigger}
      </button>
      {isOpen && (
        <div
          className="atm-chip-dropdown__menu ninide-dropdown"
          data-placement="bottom"
          data-ready="true"
        >
          {children}
        </div>
      )}
    </div>
  );
}

function ModelChip({
  models,
  value,
  onChange,
  disabled,
}: {
  models: ModelOption[];
  value?: string;
  onChange: (id?: string) => void;
  disabled?: boolean;
}) {
  const selected = models.find((m) => m.id === value);
  return (
    <ToolbarDropdown
      disabled={disabled}
      trigger={
        <>
          <GlobeIcon size="sm" />
          <span className="atm-prompt-chip-label">{selected?.label ?? "Auto"}</span>
          <ChevronDownIcon size="sm" className="atm-prompt-chip-caret" />
        </>
      }
    >
      <button type="button" className={`atm-chip-option${!value ? " active" : ""}`} onClick={() => onChange(undefined)}>
        <span className="atm-chip-option-check">{!value && <CheckIcon size="sm" />}</span>
        <span>Auto</span>
      </button>
      {models.map((m) => (
        <button
          key={m.id}
          type="button"
          className={`atm-chip-option${value === m.id ? " active" : ""}`}
          onClick={() => onChange(m.id)}
        >
          <span className="atm-chip-option-check">{value === m.id && <CheckIcon size="sm" />}</span>
          <span>{m.label}</span>
        </button>
      ))}
    </ToolbarDropdown>
  );
}

function SkillChip({
  skills,
  selected,
  onToggle,
  disabled,
}: {
  skills: SkillInfo[];
  selected: string[];
  onToggle: (name: string) => void;
  disabled?: boolean;
}) {
  const locale = useLocale();
  return (
    <ToolbarDropdown
      disabled={disabled}
      trigger={
        <>
          <SkillIcon size="sm" />
          <span className="atm-prompt-chip-label">
            {locale.t("automation.picker.skills")}{selected.length > 0 ? ` (${selected.length})` : ""}
          </span>
          <ChevronDownIcon size="sm" className="atm-prompt-chip-caret" />
        </>
      }
    >
      {skills.length === 0 && <div className="atm-chip-empty">{locale.t("automation.picker.noSkills")}</div>}
      {skills.map((s) => (
        <button
          key={s.name}
          type="button"
          className={`atm-chip-option${selected.includes(s.name) ? " active" : ""}`}
          onClick={() => onToggle(s.name)}
        >
          <span className="atm-chip-option-check">{selected.includes(s.name) && <CheckIcon size="sm" />}</span>
          <span>{s.displayName || s.name}</span>
        </button>
      ))}
    </ToolbarDropdown>
  );
}

function ExpertChip({
  experts,
  selectedId,
  selectedName,
  onChange,
  disabled,
}: {
  experts: AgentEntry[];
  selectedId?: string;
  selectedName?: string;
  onChange: (id?: string, name?: string) => void;
  disabled?: boolean;
}) {
  const locale = useLocale();
  return (
    <ToolbarDropdown
      disabled={disabled}
      trigger={
        <>
          <ExpertIcon size="sm" />
          <span className="atm-prompt-chip-label">
            {selectedId ? selectedName || selectedId : locale.t("automation.picker.selectExpert")}
          </span>
          <ChevronDownIcon size="sm" className="atm-prompt-chip-caret" />
        </>
      }
    >
      <button type="button" className={`atm-chip-option${!selectedId ? " active" : ""}`} onClick={() => onChange(undefined, undefined)}>
        <span className="atm-chip-option-check">{!selectedId && <CheckIcon size="sm" />}</span>
        <span>{locale.t("automation.picker.noExpert")}</span>
      </button>
      {experts.map((e) => (
        <button
          key={e.name}
          type="button"
          className={`atm-chip-option${selectedId === e.name ? " active" : ""}`}
          onClick={() => onChange(e.name, e.name)}
        >
          <span className="atm-chip-option-check">{selectedId === e.name && <CheckIcon size="sm" />}</span>
          <span>{e.name}</span>
        </button>
      ))}
    </ToolbarDropdown>
  );
}

function WorkspaceInput({
  id,
  workspaces,
  value,
  onChange,
  disabled,
}: {
  id?: string;
  workspaces: WorkspaceInfo[];
  value: string;
  onChange: (cwd: string) => void;
  disabled?: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handler = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setIsOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [isOpen]);

  return (
    <div className="atm-workspace-input" ref={containerRef}>
      <input
        id={id}
        type="text"
        className="atm-modal-input"
        value={value}
        disabled={disabled}
        placeholder=""
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => workspaces.length > 0 && setIsOpen(true)}
      />
      {isOpen && workspaces.length > 0 && (
        <div className="atm-workspace-input__dropdown">
          {workspaces.map((w) => (
            <button
              key={w.cwd}
              type="button"
              className="atm-workspace-input__option"
              onClick={() => {
                onChange(w.cwd);
                setIsOpen(false);
              }}
            >
              <span className="atm-workspace-input__option-path">{w.cwd}</span>
              {w.lastTitle && <span className="atm-workspace-input__option-title">{w.lastTitle}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

type HistoryFilter = "all" | "success" | "failed" | "running" | "archived";

const HISTORY_FILTERS: { key: HistoryFilter; labelKey: string }[] = [
  { key: "all", labelKey: "automation.history.all" },
  { key: "success", labelKey: "automation.history.success" },
  { key: "failed", labelKey: "automation.history.failed" },
  { key: "running", labelKey: "automation.history.running" },
  { key: "archived", labelKey: "automation.history.archived" },
];

function RunStatusIcon({ status }: { status: string }) {
  if (status === "running") {
    return (
      <span className="atm-status-icon-spinning" style={{ display: "inline-flex" }}>
        <RunningStatusIcon size={16} color="var(--wb-status-success)" />
      </span>
    );
  }
  if (status === "success") return <CheckBoldIcon size={16} color="var(--wb-status-success)" />;
  if (status === "failed") return <ErrorCircleIcon size={16} />;
  return <CheckIcon size={16} />;
}

function RunHistory({
  records,
  onArchive,
  onDelete,
}: {
  records: AutomationRunRecord[];
  onArchive: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  const locale = useLocale();
  const [filter, setFilter] = useState<HistoryFilter>("all");
  const [filterOpen, setFilterOpen] = useState(false);
  const filterRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!filterOpen) return;
    const handler = (e: MouseEvent) => {
      if (filterRef.current && !filterRef.current.contains(e.target as Node)) setFilterOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [filterOpen]);

  const filtered = useMemo(() => {
    const items = records.filter((item) => {
      if (filter === "all") return true;
      if (filter === "archived") return !!item.archived;
      if (filter === "success") return item.status === "success" && !item.archived;
      if (filter === "failed") return item.status === "failed" && !item.archived;
      if (filter === "running") return item.status === "running" && !item.archived;
      return true;
    });
    return [...items].sort((a, b) => (a.archived ? 1 : 0) - (b.archived ? 1 : 0));
  }, [records, filter]);

  return (
    <div className="atm-detail-run-history">
      <div className="atm-detail-run-history-header">
        <span className="atm-detail-run-history-title">
          {locale.t("automation.history.title", { count: records.length })}
        </span>
        <div className="atm-filter-wrap" ref={filterRef}>
          <button
            type="button"
            className={`atm-detail-filter-btn${filter !== "all" ? " atm-detail-filter-btn--active" : ""}`}
            onClick={() => setFilterOpen((v) => !v)}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
              <path d="M2 4h12M4.5 8h7M6.5 12h3" />
            </svg>
            {filter !== "all" && <span className="atm-filter-dot" />}
          </button>
          {filterOpen && (
            <div className="atm-filter-menu">
              {HISTORY_FILTERS.map((f) => (
                <button
                  key={f.key}
                  type="button"
                  className={`atm-chip-option${filter === f.key ? " active" : ""}`}
                  onClick={() => {
                    setFilter(f.key);
                    setFilterOpen(false);
                  }}
                >
                  <span className="atm-chip-option-check">{filter === f.key && <CheckIcon size="sm" />}</span>
                  <span>{locale.t(f.labelKey)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="atm-detail-run-history-list">
        {filtered.length === 0 && <div className="atm-panel-empty">{locale.t("automation.history.empty")}</div>}
        {filtered.map((item) => {
          const canArchive = !item.archived && item.status !== "running";
          return (
            <div
              key={item.id}
              className={`atm-run-history-item${canArchive ? " atm-run-history-item--archivable" : ""}${item.archived ? " atm-run-history-item--archived" : ""}`}
            >
              <span className="atm-run-history-item-name">{item.automationName}</span>
              <div className="atm-run-history-item-right">
                <span className="atm-run-history-item-time">
                  {new Date(item.finishedAt || item.startedAt).toLocaleTimeString(locale.current(), {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
                <span className={`atm-run-history-item-status ${item.status}`}>
                  {item.archived ? (
                    <ArchiveIcon size={16} color="var(--wb-icon-secondary, var(--wb-text-medium))" />
                  ) : (
                    <RunStatusIcon status={item.status} />
                  )}
                </span>
                {canArchive && (
                  <button
                    type="button"
                    className="atm-run-history-item-archive"
                    title={locale.t("automation.history.archive")}
                    onClick={(e) => {
                      e.stopPropagation();
                      onArchive(item.id);
                    }}
                  >
                    <ArchiveIcon width={16} height={16} />
                  </button>
                )}
                {item.archived && (
                  <button
                    type="button"
                    className="atm-run-history-item-delete"
                    title={locale.t("automation.history.delete")}
                    onClick={(e) => {
                      e.stopPropagation();
                      onDelete(item.id);
                    }}
                  >
                    <DeleteIcon width={16} height={16} />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const PERIODIC_OPTIONS: { labelKey: string; value: PeriodicMode }[] = [
  { labelKey: "automation.editor.daily", value: "day" },
  { labelKey: "automation.editor.weekly", value: "week" },
  { labelKey: "automation.editor.biweekly", value: "biweek" },
  { labelKey: "automation.editor.monthly", value: "month" },
  { labelKey: "automation.editor.yearly", value: "year" },
];

export function AutomationEditPage({
  mode,
  draft,
  setDraft,
  saving,
  workspaces,
  models,
  skills,
  experts,
  connectors,
  records,
  createdAt,
  onSave,
  onClose,
  onTest,
  onDelete,
  onOpenConnectorSettings,
  onArchiveRecord,
  onDeleteRecord,
}: {
  mode: "create" | "edit";
  draft: AutomationDraft;
  setDraft: (next: AutomationDraft) => void;
  saving: boolean;
  workspaces: WorkspaceInfo[];
  models: ModelOption[];
  skills: SkillInfo[];
  experts: AgentEntry[];
  connectors: ConnectorOption[];
  records: AutomationRunRecord[];
  createdAt?: string;
  onSave: () => void;
  onClose: () => void;
  onTest?: () => void;
  onDelete?: () => void;
  onOpenConnectorSettings?: () => void;
  onArchiveRecord: (id: string) => void;
  onDeleteRecord: (id: string) => void;
}) {
  const locale = useLocale();
  const t = locale.t;
  const isEditMode = mode === "edit";
  const set = (patch: Partial<AutomationDraft>) => setDraft({ ...draft, ...patch });
  const setSchedule = (patch: Partial<AutomationSchedule>) =>
    setDraft({ ...draft, schedule: { ...draft.schedule, ...patch } });

  const scheduleMode: ScheduleMode = scheduleModeOf(draft);
  const periodicMode = inferPeriodicMode(draft.schedule);

  const isRecurringSelectionEmpty =
    scheduleMode === "periodic"
      ? periodicMode === "week" || periodicMode === "biweek"
        ? draft.schedule.byday.length === 0
        : periodicMode === "month"
          ? draft.schedule.bymonthday.length === 0
          : periodicMode === "year"
            ? draft.schedule.bymonth.length === 0 || draft.schedule.bymonthday.length === 0
            : false
      : scheduleMode === "interval"
        ? draft.schedule.byday.length === 0
        : false;

  const handleScheduleModeChange = (next: ScheduleMode) => {
    if (next === "periodic") {
      setDraft({
        ...draft,
        scheduleType: "recurring",
        schedule:
          draft.schedule.freq === "HOURLY"
            ? { ...draft.schedule, freq: "DAILY", interval: 1, byday: [...ALL_DAYS] }
            : draft.schedule,
      });
      return;
    }
    if (next === "interval") {
      const intervalHours = Math.max(1, draft.schedule.intervalHours || 1);
      setDraft({
        ...draft,
        scheduleType: "recurring",
        schedule: {
          ...draft.schedule,
          freq: "HOURLY",
          interval: intervalHours,
          intervalHours,
          byday: draft.schedule.byday.length > 0 ? sortWeekdays(draft.schedule.byday) : [...ALL_DAYS],
        },
      });
      return;
    }
    setDraft({ ...draft, scheduleType: "once", validFromDate: "", validUntilDate: "" });
  };

  const handlePeriodicModeChange = (val: PeriodicMode) => {
    if (val === "day") {
      setSchedule({ freq: "DAILY", interval: 1, byday: [...ALL_DAYS] });
      return;
    }
    if (val === "week" || val === "biweek") {
      setSchedule({ freq: "WEEKLY", interval: val === "biweek" ? 2 : 1, byday: sortWeekdays(draft.schedule.byday) });
      return;
    }
    if (val === "month") {
      setSchedule({ freq: "MONTHLY", interval: 1, bymonthday: sortMonthDays(draft.schedule.bymonthday) });
      return;
    }
    setSchedule({
      freq: "YEARLY",
      interval: 1,
      bymonth: sortMonths(draft.schedule.bymonth),
      bymonthday: sortMonthDays(draft.schedule.bymonthday),
    });
  };

  const handleIntervalWeekdayToggle = (day: WeekdayCode) => {
    const selected = sortWeekdays(draft.schedule.byday);
    const exists = selected.includes(day);
    if (exists && selected.length === 1) return;
    setSchedule({
      byday: exists ? selected.filter((d) => d !== day) : sortWeekdays([...selected, day]),
    });
  };

  const yearlySelectedMonth = draft.schedule.bymonth[0] || 0;
  const yearlySelectedDay = draft.schedule.bymonthday[0] || 0;
  const yearlyMaxDay = getYearlyMaxDay(yearlySelectedMonth || 1);

  const selectedCwd = draft.cwds.split(",").map((c) => c.trim()).filter(Boolean)[0] ?? "";

  return (
    <div className="atm-detail-page">
      {null}
      <div className="atm-detail-header" data-ninide-drag>
        <div className="atm-detail-header-left">
          <div className="atm-detail-breadcrumb">
            <span className="atm-detail-status-icon">
              <AlarmClockIcon className="atm-task-status-icon atm-task-status-icon--scheduled" />
            </span>
            <button type="button" className="atm-detail-breadcrumb-link" onClick={onClose}>
              {t("automation.editor.automations")}
            </button>
            <span className="atm-detail-breadcrumb-sep">/</span>
            <span className="atm-detail-breadcrumb-current">
              {draft.name || t(isEditMode ? "automation.editor.edit" : "automation.editor.create")}
            </span>
          </div>
        </div>
        <div className="atm-detail-header-right">
          <div className="atm-detail-icon-actions">
            {isEditMode && onTest && (
              <button
                type="button"
                className="atm-detail-icon-btn"
                title={t("automation.editor.testRun")}
                disabled={saving}
                onClick={onTest}
              >
                <PlayIcon width={16} height={16} />
              </button>
            )}
            {isEditMode && onDelete && (
              <button
                type="button"
                className="atm-detail-icon-btn"
                title={t("common.delete")}
                disabled={saving}
                onClick={onDelete}
              >
                <DeleteIcon width={16} height={16} />
              </button>
            )}
          </div>
          <div className="atm-detail-btn-actions">
            <button
              type="button"
              className="atm-detail-btn atm-detail-btn--secondary"
              disabled={saving}
              onClick={onClose}
            >
              {t("common.cancel")}
            </button>
            <button
              type="button"
              className="atm-detail-btn atm-detail-btn--primary"
              disabled={saving || isRecurringSelectionEmpty}
              onClick={onSave}
            >
              {t("common.save")}
            </button>
          </div>
        </div>
      </div>

      {null}
      <div className="atm-detail-content">
        <div className="atm-modal-body">
          {null}
          <label className="atm-modal-label" htmlFor="atm-edit-name">{t("automation.editor.name")}</label>
          <input
            id="atm-edit-name"
            type="text"
            className="atm-modal-input"
            value={draft.name}
            disabled={saving}
            onChange={(e) => set({ name: e.target.value })}
          />

          {null}
          <label className="atm-modal-label" htmlFor="atm-edit-cwd">
            {t("automation.editor.workspace")}
            <span className="atm-modal-hint atm-modal-hint-inline"> {t("automation.editor.optional")}</span>
          </label>
          <WorkspaceInput
            id="atm-edit-cwd"
            workspaces={workspaces}
            value={selectedCwd}
            disabled={saving}
            onChange={(cwd) => set({ cwds: cwd })}
          />

          {null}
          <label className="atm-modal-label" htmlFor="atm-edit-prompt">{t("automation.editor.prompt")}</label>
          <div className="atm-modal-chat-input">
            <textarea
              id="atm-edit-prompt"
              className="atm-prompt-textarea"
              value={draft.prompt}
              disabled={saving}
              onChange={(e) => set({ prompt: e.target.value })}
            />
            <div className="atm-prompt-toolbar">
              <ModelChip
                models={models}
                value={draft.modelId}
                disabled={saving}
                onChange={(id) => set({ modelId: id })}
              />
              <SkillChip
                skills={skills}
                selected={draft.skills}
                disabled={saving}
                onToggle={(name) =>
                  set({
                    skills: draft.skills.includes(name)
                      ? draft.skills.filter((s) => s !== name)
                      : [...draft.skills, name],
                  })
                }
              />
              <ExpertChip
                experts={experts}
                selectedId={draft.expertId}
                selectedName={draft.expertName}
                disabled={saving}
                onChange={(id, name) => set({ expertId: id, expertName: name })}
              />
              <AutomationPermissionPicker
                value={draft.permissionMode as AutomationPermissionMode}
                disabled={saving}
                onChange={(permissionMode) => set({ permissionMode })}
              />
            </div>
          </div>

          {null}
          <ConnectorSelector
            options={connectors}
            selectedIds={draft.connectorIds}
            onChange={(connectorIds) => set({ connectorIds })}
            onManageConnectors={onOpenConnectorSettings}
            disabled={saving}
          />

          {null}
          <span className="atm-modal-label" id="atm-schedule-label">{t("automation.editor.frequency")}</span>
          <div role="group" aria-labelledby="atm-schedule-label">
            <Segmented
              className="atm-schedule-tabs"
              value={scheduleMode}
              onChange={(v) => handleScheduleModeChange(v as ScheduleMode)}
              options={[
                { value: "periodic", label: t("automation.editor.recurring") },
                { value: "interval", label: t("automation.editor.interval") },
                { value: "once", label: t("automation.editor.once") },
              ]}
            />
          </div>

          {scheduleMode === "periodic" && (
            <div className="atm-schedule-daily">
              <div className="atm-frequency-controls atm-periodic-controls">
                <CustomSelect
                  value={periodicMode}
                  options={PERIODIC_OPTIONS.map(({ labelKey, value }) => ({ label: t(labelKey), value }))}
                  disabled={saving}
                  onChange={(v) => handlePeriodicModeChange(v as PeriodicMode)}
                />
                {(periodicMode === "week" || periodicMode === "biweek") && (
                  <WeekdayMultiPicker
                    values={draft.schedule.byday}
                    disabled={saving}
                    requireOne
                    onChange={(byday) => setSchedule({ byday })}
                  />
                )}
                {periodicMode === "month" && (
                  <MonthdayMultiPicker
                    values={draft.schedule.bymonthday}
                    disabled={saving}
                    onChange={(bymonthday) => setSchedule({ bymonthday })}
                  />
                )}
                {periodicMode === "year" && (
                  <div className="atm-yearly-selectors">
                    <CustomSelect
                      value={yearlySelectedMonth ? String(yearlySelectedMonth) : ""}
                      placeholder={t("automation.editor.selectMonth")}
                      options={MONTHS.map((m) => ({
                        label: new Date(2020, m - 1, 1).toLocaleString(locale.current(), { month: "long" }),
                        value: String(m),
                      }))}
                      disabled={saving}
                      onChange={(val) => {
                        const month = Number(val) || 0;
                        const nextMax = getYearlyMaxDay(month || 1);
                        const currentDay = draft.schedule.bymonthday[0] || 0;
                        const normalizedDay = currentDay > nextMax ? nextMax : currentDay;
                        setSchedule({
                          bymonth: month ? [month] : [],
                          bymonthday: normalizedDay ? [normalizedDay] : [],
                        });
                      }}
                    />
                    <CustomSelect
                      value={yearlySelectedDay ? String(yearlySelectedDay) : ""}
                      placeholder={t("automation.picker.selectDate")}
                      options={MONTH_DAYS.filter((d) => d <= yearlyMaxDay).map((d) => ({
                        label: formatOrdinalDay(d),
                        value: String(d),
                      }))}
                      disabled={saving}
                      onChange={(val) => {
                        const day = Number(val) || 0;
                        setSchedule({ bymonthday: day ? [day] : [] });
                      }}
                    />
                  </div>
                )}
                <TimePicker
                  value={`${pad2(draft.schedule.byhour)}:${pad2(draft.schedule.byminute)}`}
                  disabled={saving}
                  onChange={(next) => {
                    const { hour, minute } = parseTimeValue(next);
                    setSchedule({ byhour: hour, byminute: minute });
                  }}
                />
              </div>
            </div>
          )}

          {scheduleMode === "interval" && (
            <div className="atm-schedule-interval">
              <span className="atm-schedule-interval-prefix">{t("automation.editor.every")}</span>
              <input
                type="number"
                className="atm-modal-input atm-schedule-interval-input"
                min={1}
                value={String(draft.schedule.intervalHours)}
                disabled={saving}
                onChange={(e) => {
                  const intervalHours = Math.max(1, Number(e.target.value) || 1);
                  setSchedule({
                    freq: "HOURLY",
                    interval: intervalHours,
                    intervalHours,
                    byday: draft.schedule.byday.length > 0 ? draft.schedule.byday : [...ALL_DAYS],
                  });
                }}
              />
              <span className="atm-schedule-interval-unit">{t("automation.editor.hours")}</span>
              <IntervalDayChips
                values={draft.schedule.byday}
                disabled={saving}
                onToggle={handleIntervalWeekdayToggle}
              />
            </div>
          )}

          {scheduleMode === "once" && (
            <div className="atm-schedule-once">
              <div className="atm-frequency-controls">
                <TimePicker
                  value={draft.scheduledTime ?? "09:00"}
                  disabled={saving}
                  onChange={(next) => set({ scheduledTime: next || "09:00" })}
                />
                <SingleDatePicker
                  value={draft.scheduledDate}
                  disabled={saving}
                  onChange={(scheduledDate) => set({ scheduledDate })}
                />
              </div>
            </div>
          )}

          {null}
          {scheduleMode !== "once" && (
            <>
              <span className="atm-modal-label" id="atm-validity-label">
                {t("automation.editor.activeDates")}
                <span className="atm-modal-hint atm-modal-hint-inline"> {t("automation.editor.activeDatesHint")}</span>
              </span>
              <div role="group" aria-labelledby="atm-validity-label">
                <ValidityRangePicker
                  startDate={draft.validFromDate}
                  endDate={draft.validUntilDate}
                  disabled={saving}
                  onChange={(validFromDate, validUntilDate) => set({ validFromDate, validUntilDate })}
                />
              </div>
            </>
          )}

          {null}
          <div className="atm-schedule-push-toggle">
            <div className="atm-push-toggle-left">
              <span className="atm-toggle-text">{t("automation.editor.sendToWechat")}</span>
              <span
                className="atm-push-info-icon"
                title={t("automation.editor.sendToWechatHint")}
              >
                <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
                  <path
                    opacity="0.3"
                    transform="translate(0.667, 0.667)"
                    d="M7.3333 13.3333C10.647 13.3333 13.3333 10.647 13.3333 7.3333C13.3333 4.0196 10.647 1.3333 7.3333 1.3333C4.0196 1.3333 1.3333 4.0196 1.3333 7.3333C1.3333 10.647 4.0196 13.3333 7.3333 13.3333ZM14.6667 7.3333C14.6667 11.3834 11.3834 14.6667 7.3333 14.6667C3.2832 14.6667 0 11.3834 0 7.3333C0 3.2832 3.2832 0 7.3333 0C11.3834 0 14.6667 3.2832 14.6667 7.3333ZM6.6667 11L6.6667 6L8 6L8 11L6.6667 11ZM8 5L6.6641 5L6.6641 3.6641L8 3.6641L8 5Z"
                  />
                </svg>
              </span>
            </div>
            <Switch
              className="atm-push-switch"
              checked={draft.pushToWeChat ?? false}
              disabled={saving}
              onChange={(pushToWeChat) => set({ pushToWeChat })}
            />
          </div>

          {null}
          {isEditMode && createdAt && (
            <div className="atm-detail-created-at">
              {t("automation.editor.created")}{" "}
              {new Date(createdAt).toLocaleDateString(locale.current(), {
                year: "numeric",
                month: "numeric",
                day: "numeric",
              })}
            </div>
          )}
        </div>

        {null}
        {isEditMode && (
          <RunHistory records={records} onArchive={onArchiveRecord} onDelete={onDeleteRecord} />
        )}
      </div>
    </div>
  );
}
