/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type {
  Automation,
  AutomationSchedule,
} from "@ninide/shared-types";
import { ALL_DAYS, type AutomationTemplate, type WeekdayCode } from "./templateConfig";

export { ALL_DAYS };
export type { WeekdayCode };

export const DAY_LABELS: Record<WeekdayCode, string> = {
  MO: "Mon",
  TU: "Tue",
  WE: "Wed",
  TH: "Thu",
  FR: "Fri",
  SA: "Sat",
  SU: "Sun",
};

export const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);
export const MONTH_DAYS = Array.from({ length: 31 }, (_, i) => i + 1);

export type ScheduleMode = "periodic" | "interval" | "once";
export type PeriodicMode = "day" | "week" | "biweek" | "month" | "year";

export type AutomationDraft = Omit<Automation, "createdAt" | "nextRunAt" | "lastRunAt">;

export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function formatOrdinalDay(day: number): string {
  const lastTwoDigits = day % 100;
  const suffix =
    lastTwoDigits >= 11 && lastTwoDigits <= 13
      ? "th"
      : day % 10 === 1
        ? "st"
        : day % 10 === 2
          ? "nd"
          : day % 10 === 3
            ? "rd"
            : "th";
  return `${day}${suffix}`;
}

export function formatDateInputValue(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function todayDateInput(): string {
  return formatDateInputValue(new Date());
}

export function parseTimeValue(value: string): { hour: number; minute: number } {
  const [h, m] = value.split(":");
  return { hour: Number(h) || 0, minute: Number(m) || 0 };
}

export function sortWeekdays(days: string[]): WeekdayCode[] {
  return [...new Set(days.filter((d): d is WeekdayCode => (ALL_DAYS as readonly string[]).includes(d)))].sort(
    (a, b) => ALL_DAYS.indexOf(a) - ALL_DAYS.indexOf(b),
  );
}

export function sortMonthDays(days: number[]): number[] {
  return [...new Set(days)].filter((d) => d >= 1 && d <= 31).sort((a, b) => a - b);
}

export function sortMonths(months: number[]): number[] {
  return [...new Set(months)].filter((m) => m >= 1 && m <= 12).sort((a, b) => a - b);
}

export function getYearlyMaxDay(month: number): number {
  if ([1, 3, 5, 7, 8, 10, 12].includes(month)) return 31;
  if ([4, 6, 9, 11].includes(month)) return 30;
  return 29;
}

export function scheduleModeOf(draft: Pick<AutomationDraft, "scheduleType" | "schedule">): ScheduleMode {
  if (draft.scheduleType === "once") return "once";
  return draft.schedule.freq === "HOURLY" ? "interval" : "periodic";
}

export function inferPeriodicMode(schedule: AutomationSchedule): PeriodicMode {
  switch (schedule.freq) {
    case "WEEKLY":
      return schedule.interval === 2 ? "biweek" : "week";
    case "MONTHLY":
      return "month";
    case "YEARLY":
      return "year";
    default:
      return "day";
  }
}

export function defaultSchedule(): AutomationSchedule {
  return {
    freq: "DAILY",
    interval: 1,
    byday: [...ALL_DAYS],
    bymonthday: [],
    bymonth: [],
    byhour: 9,
    byminute: 0,
    intervalHours: 1,
  };
}

export function buildDraft(template?: AutomationTemplate): AutomationDraft {
  return {
    id: "",
    name: template?.title ?? "",
    prompt: template?.prompt ?? "",
    cwds: "",
    status: "ACTIVE",
    modelId: undefined,
    modelIsThinking: false,
    skills: [],
    expertId: undefined,
    expertName: undefined,
    connectorIds: [],
    permissionMode: "fullAccess",
    scheduleType: template?.scheduleType ?? "recurring",
    schedule: template ? { ...template.schedule, byday: [...template.schedule.byday] } : defaultSchedule(),
    scheduledDate: template?.scheduledDate ?? todayDateInput(),
    scheduledTime: template?.scheduledTime ?? "09:00",
    validFromDate: template?.validFromDate ?? "",
    validUntilDate: template?.validUntilDate ?? "",
    pushToWeChat: false,
  };
}

export function draftFromAutomation(a: Automation): AutomationDraft {
  return {
    id: a.id,
    name: a.name,
    prompt: a.prompt,
    cwds: a.cwds,
    status: a.status,
    modelId: a.modelId,
    modelIsThinking: a.modelIsThinking ?? false,
    skills: [...(a.skills ?? [])],
    expertId: a.expertId,
    expertName: a.expertName,
    connectorIds: [...(a.connectorIds ?? [])],
    permissionMode: a.permissionMode ?? "fullAccess",
    scheduleType: a.scheduleType ?? "recurring",
    schedule: {
      ...a.schedule,
      byday: [...a.schedule.byday],
      bymonthday: [...a.schedule.bymonthday],
      bymonth: [...a.schedule.bymonth],
    },
    scheduledDate: a.scheduledDate ?? todayDateInput(),
    scheduledTime: a.scheduledTime ?? "09:00",
    validFromDate: a.validFromDate ?? "",
    validUntilDate: a.validUntilDate ?? "",
    pushToWeChat: a.pushToWeChat ?? false,
  };
}

export function automationFromDraft(draft: AutomationDraft, existing?: Automation): Automation {
  return {
    ...draft,
    createdAt: existing?.createdAt ?? "",
    nextRunAt: existing?.nextRunAt,
    lastRunAt: existing?.lastRunAt,
  };
}

function timeLabel(schedule: AutomationSchedule): string {
  return `${pad2(schedule.byhour)}:${pad2(schedule.byminute)}`;
}

function isWorkdays(byday: string[]): boolean {
  return (
    byday.length === 5 &&
    ["MO", "TU", "WE", "TH", "FR"].every((d) => byday.includes(d))
  );
}

function dayListLabel(byday: string[]): string {
  return sortWeekdays(byday).map((d) => DAY_LABELS[d]).join("/");
}

export function describeSchedule(a: Pick<Automation, "scheduleType" | "schedule" | "scheduledDate" | "scheduledTime">): string {
  if (a.scheduleType === "once") {
    const date = a.scheduledDate ? a.scheduledDate.slice(5).replace("-", "/") : "";
    return `Once · ${date} ${a.scheduledTime ?? "09:00"}`;
  }
  const s = a.schedule;
  const t = timeLabel(s);
  switch (s.freq) {
    case "DAILY":
      return `Daily at ${t}`;
    case "WEEKLY": {
      if (isWorkdays(s.byday)) return `Every weekday at ${t}`;
      const days = dayListLabel(s.byday);
      return s.interval === 2 ? `Every other week on ${days} · ${t}` : `Weekly on ${days} · ${t}`;
    }
    case "MONTHLY":
      return `Monthly on ${sortMonthDays(s.bymonthday).map(formatOrdinalDay).join(", ")} · ${t}`;
    case "YEARLY":
      return `Yearly on ${s.bymonth[0] ?? 1}/${s.bymonthday[0] ?? 1} · ${t}`;
    case "HOURLY":
      return `Every ${Math.max(1, s.intervalHours)} hours`;
  }
}

export function describeValidity(a: Pick<Automation, "validFromDate" | "validUntilDate">): string | null {
  const from = a.validFromDate;
  const until = a.validUntilDate;
  if (from && until) return `Active from ${from} to ${until}`;
  if (from) return `Active from ${from}`;
  if (until) return `Active until ${until}`;
  return null;
}

export function startsInLabel(nextRunAt?: string): string | null {
  if (!nextRunAt) return null;
  const ms = Date.parse(nextRunAt) - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const minutes = Math.floor(ms / 60000);
  if (minutes < 1) return "Starting soon";
  if (minutes < 60) return `In ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `In ${hours} hr`;
  return `In ${Math.floor(hours / 24)} days`;
}

export function formatRunTime(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export interface ValidateOptions {
  isCreating: boolean;
  existingScheduledAt?: string;
  translate?: (key: string) => string;
}

export function scheduledAtIso(draft: Pick<AutomationDraft, "scheduledDate" | "scheduledTime">): string | undefined {
  if (!draft.scheduledDate) return undefined;
  const candidate = new Date(`${draft.scheduledDate}T${draft.scheduledTime || "09:00"}:00`);
  return Number.isNaN(candidate.getTime()) ? undefined : candidate.toISOString();
}

export function validateDraft(draft: AutomationDraft, opts: ValidateOptions): string | null {
  const message = (key: string, fallback: string) =>
    opts.translate?.(`automation.validation.${key}`) ?? fallback;
  if (!draft.name.trim()) return message("nameRequired", "Enter an automation name.");
  if (!draft.prompt.trim()) return message("promptRequired", "Enter a prompt.");

  const mode = scheduleModeOf(draft);
  if (mode === "periodic") {
    const periodic = inferPeriodicMode(draft.schedule);
    if ((periodic === "week" || periodic === "biweek") && draft.schedule.byday.length === 0) {
      return message("weekdayRequired", "Select at least one weekday.");
    }
    if (periodic === "month" && draft.schedule.bymonthday.length === 0) {
      return message("dateRequired", "Select at least one date.");
    }
    if (periodic === "year") {
      if (draft.schedule.bymonth.length === 0) return message("monthRequired", "Select a month.");
      if (draft.schedule.bymonthday.length === 0) return message("dateRequired", "Select a date.");
    }
  }
  if (mode === "interval") {
    if (draft.schedule.intervalHours < 1) return message("intervalMinimum", "The interval must be at least one hour.");
    if (draft.schedule.byday.length === 0) return message("weekdayRequired", "Select at least one weekday.");
  }
  if (mode === "once") {
    if (!draft.scheduledDate) return message("scheduledDateRequired", "Select a date for the one-time run.");
    const next = scheduledAtIso(draft);
    if (!next) return message("scheduledDateRequired", "Select a date for the one-time run.");
    const changed = opts.existingScheduledAt !== next;
    if ((opts.isCreating || changed) && Date.parse(next) <= Date.now()) {
      return message("scheduledTimeFuture", "The one-time run must be scheduled in the future.");
    }
  }
  return null;
}
