/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { EmailActionCandidateInput, EmailActionCandidate } from "./emailClassifierTypes";

const EMAIL_ACTION_TRIGGER_PATTERNS: ReadonlyArray<{ regex: RegExp; source: EmailActionCandidate["source"] }> = [
  { regex: /(?:\u8bf7|\u9ebb\u70e6|\u70e6\u8bf7|\u6073\u8bf7|\u5e0c\u671b|\u671f\u5f85)\s*([^\n\u3002.!?\uff01\uff1f;;\uff1b]{2,80})/g, source: "heuristic-imperative" },
  { regex: /\b(?:please|kindly|could you|can you|would you)\s+([^\n.!?]{2,80})/gi, source: "heuristic-imperative" },
  { regex: /(?:\u80fd\u5426|\u53ef\u4e0d\u53ef\u4ee5|\u662f\u5426\u53ef\u4ee5|\u65b9\u4fbf|\u613f\u610f)\s*([^\n\u3002.!?\uff01\uff1f;;\uff1b]{2,80})/g, source: "heuristic-imperative" },
  { regex: /(?:\u5ba1\u6279|\u5ba1\u6838|\u786e\u8ba4|\u7b7e\u5b57|\u56de\u7b7e|\u7b7e\u7f72|\u6279\u51c6|agree|approve|sign)\s*([^\n\u3002.!?\uff01\uff1f;;\uff1b]{2,80})/g, source: "heuristic-imperative" },
  { regex: /(?:\u56de\u590d|\u53cd\u9988|\u63d0\u4f9b|\u5b89\u6392|\u53d1\u9001|\u5904\u7406|\u5b8c\u6210|\u51c6\u5907)\s*([^\n\u3002.!?\uff01\uff1f;;\uff1b]{2,80})/g, source: "heuristic-deadline" },
];

const EMAIL_NOISE_KEYWORDS = [
  "newsletter", "no-reply", "noreply", "automated", "automatic",
  "notification", "alert", "digest", "weekly", "\u6bcf\u6708\u7cbe\u9009", "\u672c\u5468\u7cbe\u9009",
  "\u6bcf\u65e5\u7cbe\u9009", "weekly summary", "build succeeded", "build failed",
  "system report", "monitoring", "metrics", "p95", "\u5ef6\u8fdf",
  "\u751f\u65e5\u5feb\u4e50", "happy birthday", "\u8282\u65e5\u5feb\u4e50",
  "\u611f\u8c22\u8d35\u53f8", "\u611f\u8c22\u60a8\u7684", "\u611f\u8c22\u4f60", "\u4e0b\u6b21\u6709\u9879\u76ee", "\u4e0b\u6b21\u89c1\u9762",
  "webinar \u9080\u8bf7", "blog post", "release notes", "changelog",
  "\u56e2\u5efa", "\u516c\u544a", "[\u516c\u544a]",
];

const EMAIL_NOISE_SUBJECT_PATTERNS: RegExp[] = [
  /^InfoQ/i, /^Daily/i, /^Build\s*#/i, /^New Blog Post/i,
  /^v\d+\.\d+/, /^Webinar/i, /\u751f\u65e5\u5feb\u4e50/, /\u611f\u8c22/, /\u611f\u8c22\u8d35\u53f8/,
];

const EMAIL_REJECTED_PATTERNS = [
  /(?:\u6682\u4e0d\u91c7\u8d2d|\u6682\u4e0d\u5408\u4f5c|\u672c\u671f\u4e0d|\u4e0d\u7eed\u7b7e|\u4e0d\u53c2\u4e0e)/,
  /(?:\u672c\u671f\u6682\u4e0d|\u6682\u4e0d\u8003\u8651|\u6682\u672a\u901a\u8fc7|\u62d2\u7edd|rejected|not proceeding)/i,
];

const EMAIL_CANCELLED_PATTERNS = [
  /(?:\u53d6\u6d88|\u53d6\u6d88\uff1a|\u5df2\u53d6\u6d88|cancelled|\u5df2\u7ed3\u675f)/,
];

const EMAIL_PASSIVE_FOLLOWUP_PATTERNS = [
  /\u5df2\u8fdb\u5165.*?(?:\u5ba1\u6838|\u7ec8\u5ba1|\u5ba1\u6279)/,
  /\u5df2\u53d1\u8d27|\u8fd0\u5355\u53f7|\u9884\u8ba1.*?\u9001\u8fbe/,
  /\u4ecd\u5728.*?\u8bc4\u5ba1\u4e2d/,
  /\u6b63\u5728.*?\u5904\u7406/,
  /\u7a0d\u540e\u901a\u77e5|\u65b0\u65f6\u95f4\u7a0d\u540e/,
];

export function resolveMessageId(input: { messages: EmailActionCandidateInput["messages"]; fallback: string }): { id: string; from?: string; date?: string } {
  if (input.messages.length === 0) return { id: input.fallback };
  const head = input.messages[0]!;
  return {
    id: head.id || input.fallback,
    ...(head.from ? { from: head.from } : {}),
    ...(head.date ? { date: head.date } : {}),
  };
}

export function extractAbsoluteDate(text: string, baseDate: Date): string | undefined {
  let earliest: string | undefined;
  for (const m of text.matchAll(/\b(\d{4}-\d{2}-\d{2})\b/g)) {
    const key = m[1]!;
    if (!earliest || key < earliest) earliest = key;
  }
  for (const m of text.matchAll(/\b(\d{1,2})[/\u6708-](\d{1,2})(?:[/\u6708-](\d{2,4}))?\b/g)) {
    const month = parseInt(m[1]!, 10);
    const day = parseInt(m[2]!, 10);
    let year = m[3] ? parseInt(m[3], 10) : baseDate.getFullYear();
    if (year < 100) year += 2000;
    const candidate = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    if (!earliest || candidate < earliest) earliest = candidate;
  }
  for (const m of text.matchAll(/(\d{1,2})\s*\u6708\s*(\d{1,2})\s*[\u65e5\u53f7]/g)) {
    const month = parseInt(m[1]!, 10);
    const day = parseInt(m[2]!, 10);
    const candidate = `${baseDate.getFullYear()}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    if (!earliest || candidate < earliest) earliest = candidate;
  }
  return earliest;
}

export function extractRelativeDate(text: string, baseDate: Date): string | undefined {
  const weekdayMap: Record<string, number> = { "\u4e00": 1, "\u4e8c": 2, "\u4e09": 3, "\u56db": 4, "\u4e94": 5, "\u516d": 6, "\u65e5": 0, "\u5929": 0 };
  const targetWeekday = (text.match(/(?:\u672c\u5468|\u4e0b\u5468)([\u4e00\u4e8c\u4e09\u56db\u4e94\u516d\u65e5\u5929])/) ?? [])[1];
  if (!targetWeekday) {
    const directDay = text.match(/(\d{1,2})\s*\u5929\u540e/);
    if (directDay) {
      const offset = parseInt(directDay[1]!, 10);
      const target = new Date(baseDate.getTime() + offset * 24 * 60 * 60 * 1000);
      return target.toISOString().slice(0, 10);
    }
    const directWeeks = text.match(/(\d{1,2})\s*\u5468\u540e/);
    if (directWeeks) {
      const offset = parseInt(directWeeks[1]!, 10);
      const target = new Date(baseDate.getTime() + offset * 7 * 24 * 60 * 60 * 1000);
      return target.toISOString().slice(0, 10);
    }
    return undefined;
  }
  const offset = targetWeekday === "\u672c" ? 0 : 7;
  const today = baseDate.getDay();
  const targetDay = weekdayMap[targetWeekday] ?? today;
  const diff = (targetDay - today + 7) % 7 + offset;
  const target = new Date(baseDate.getTime() + diff * 24 * 60 * 60 * 1000);
  return target.toISOString().slice(0, 10);
}

export function extractDueDate(text: string, baseDate: Date): string | undefined {
  return extractAbsoluteDate(text, baseDate) ?? extractRelativeDate(text, baseDate);
}

export function isNoiseEmail(input: EmailActionCandidateInput): boolean {
  const subject = input.subject ?? "";
  const body = input.body ?? "";
  const haystack = `${subject}\n${body}`;
  for (const pattern of EMAIL_NOISE_SUBJECT_PATTERNS) {
    if (pattern.test(subject)) return true;
  }
  return EMAIL_NOISE_KEYWORDS.some((keyword) => haystack.includes(keyword));
}

export function isRejectedEmail(input: EmailActionCandidateInput): boolean {
  const haystack = `${input.subject ?? ""}\n${input.body ?? ""}`;
  return EMAIL_REJECTED_PATTERNS.some((pattern) => pattern.test(haystack));
}

export function isCancelledEmail(input: EmailActionCandidateInput): boolean {
  const haystack = `${input.subject ?? ""}\n${input.body ?? ""}`;
  return EMAIL_CANCELLED_PATTERNS.some((pattern) => pattern.test(haystack));
}

export function isPassiveFollowupEmail(input: EmailActionCandidateInput): boolean {
  return EMAIL_PASSIVE_FOLLOWUP_PATTERNS.some((pattern) => pattern.test(input.body ?? ""));
}

export function trimActionContent(content: string): string {
  const trimmed = content.replace(/\s+/g, " ").trim();
  if (trimmed.length <= 30) return trimmed;
  return `${trimmed.slice(0, 28)}…`;
}

export function getEmailActionTriggerPatterns(): ReadonlyArray<{ regex: RegExp; source: EmailActionCandidate["source"] }> {
  return EMAIL_ACTION_TRIGGER_PATTERNS;
}
