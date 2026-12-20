/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ToolCallView } from "@app/ui-state/session-store";
import { formatRetryStatusLabel, type AgentPhase } from "@app/agent-rpc/stream/agent-phase";
import { extractCommandString, isTerminalToolKind } from "../terminalInvocation";
import { extractTargetFromRawInput, formatToolCardPresentation, formatToolGroupPresentation } from "./card";
import { basenameShort, classifyToolCategory, truncateLabel } from "./categories";
import type { ActivityGroupPartLike, ActivityGroupPresentation, ActivityGroupTiming } from "./types";

export function formatCompactElapsed(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return "";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const totalSec = Math.floor(ms / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const mins = Math.floor(totalSec / 60);
  const remSec = totalSec % 60;
  return remSec === 0 ? `${mins}m` : `${mins}m ${remSec}s`;
}

function extractLiveThoughtPreview(parts?: readonly ActivityGroupPartLike[]): string {
  if (!parts || parts.length === 0) return "";
  for (let i = parts.length - 1; i >= 0; i--) {
    const part = parts[i];
    if (!part || part.kind !== "thought" || typeof part.text !== "string") continue;
    const lines = part.text
      .split(/\r?\n/)
      .map((l) => l.replace(/^[#>*\-\s`]+/, "").replace(/[`*_]+/g, "").trim())
      .filter(Boolean);
    const chosen = lines[lines.length - 1] ?? "";
    if (!chosen) continue;
    return chosen.length > 88 ? `${chosen.slice(0, 85)}...` : chosen;
  }
  return "";
}

function summarizeCategoryCounts(toolCalls: readonly ToolCallView[]): string {
  const counts = new Map<string, number>();
  for (const tc of toolCalls) {
    const cat = classifyToolCategory(tc.kind);
    counts.set(cat, (counts.get(cat) ?? 0) + 1);
  }
  const phrases: string[] = [];
  for (const [cat, count] of counts.entries()) {
    switch (cat) {
      case "terminal":
        phrases.push(`ran ${count} ${count === 1 ? "command" : "commands"}`);
        break;
      case "read":
        phrases.push(`read ${count} ${count === 1 ? "file" : "files"}`);
        break;
      case "search":
        phrases.push(`searched ${count} ${count === 1 ? "pattern" : "patterns"}`);
        break;
      case "analyze":
        phrases.push(`analyzed ${count} ${count === 1 ? "target" : "targets"}`);
        break;
      case "edit":
        phrases.push(`edited ${count} ${count === 1 ? "file" : "files"}`);
        break;
      case "task":
        phrases.push(`delegated ${count} ${count === 1 ? "task" : "tasks"}`);
        break;
      default:
        phrases.push(`ran ${count} ${count === 1 ? "tool" : "tools"}`);
        break;
    }
  }
  return phrases.join(", ");
}

function computeGroupElapsedMs(
  toolCalls: readonly ToolCallView[],
  nowMs = Date.now(),
  timing?: ActivityGroupTiming,
): number | null {
  let minStart = Infinity;
  let maxEnd = -Infinity;
  let anyActive = false;
  let summedDurationMs = 0;
  let hasExplicitDuration = false;
  for (const tc of toolCalls) {
    if (tc.status === "in_progress") anyActive = true;
    if (typeof tc.durationMs === "number" && Number.isFinite(tc.durationMs) && tc.durationMs >= 0) {
      summedDurationMs += tc.durationMs;
      hasExplicitDuration = true;
    }
    if (typeof tc.startedAt === "number") {
      if (tc.startedAt < minStart) minStart = tc.startedAt;
      if (typeof tc.completedAt === "number" && tc.completedAt > maxEnd) maxEnd = tc.completedAt;
      else if (tc.status === "in_progress") anyActive = true;
    }
  }
  const hasToolStart = Number.isFinite(minStart);
  if (
    typeof timing?.startedAt === "number" &&
    Number.isFinite(timing.startedAt) &&
    (!hasToolStart || (minStart >= 1_000_000_000_000 && timing.startedAt < minStart))
  ) {
    minStart = timing.startedAt;
  }
  if (!Number.isFinite(minStart)) {
    return hasExplicitDuration ? Math.max(0, summedDurationMs) : null;
  }
  const settledEndCandidate =
    typeof timing?.completedAt === "number" &&
    Number.isFinite(timing.completedAt) &&
    (!Number.isFinite(maxEnd) || (maxEnd >= 1_000_000_000_000 && timing.completedAt > maxEnd))
      ? timing.completedAt
      : maxEnd;
  const end = anyActive || !Number.isFinite(settledEndCandidate) ? nowMs : settledEndCandidate;
  const wallMs = Math.max(0, end - minStart);
  if (!anyActive && hasExplicitDuration && wallMs < summedDurationMs) {
    return summedDurationMs;
  }
  return wallMs;
}

function isGitToolOrCommand(tc: ToolCallView): boolean {
  const k = (tc.kind || "").toLowerCase();
  if (k.startsWith("git_") || k === "gitstatus" || k === "gitdiff" || k === "gitlog") return true;
  if (!isTerminalToolKind(tc.kind)) return false;
  const cmd = extractCommandString(tc).trim().toLowerCase();
  return /^(?:git\s+|gh\s+)/.test(cmd);
}

function classifyShellIntent(cmd: string): "test" | "build" | "git" | "inspect" | "other" {
  const lower = cmd.toLowerCase();
  if (/\b(vitest|jest|pytest|phpunit|artisan test|cargo test|go test|test)\b/.test(lower)) return "test";
  if (/\b(tsc|typecheck|vite build|build|eslint|lint)\b/.test(lower)) return "build";
  if (/^\s*git\b/.test(lower)) return "git";
  if (/^(ls|dir|cat|sed|head|tail|find|grep|rg|select-string|get-childitem|get-content)\b/.test(lower)) return "inspect";
  return "other";
}

function summarizeUniqueSettledActivity(
  toolCalls: readonly ToolCallView[],
  nowMs: number,
  liveThought: string,
  capitalizedFallback: string,
): { verb: string; target: string } {
  const total = toolCalls.length;
  if (total === 0) {
    if (liveThought) return { verb: `Thought · ${truncateLabel(liveThought, 44)}`, target: "" };
    return { verb: "Thought", target: "" };
  }

  if (total === 1) {
    const single = formatToolCardPresentation(toolCalls[0]!, nowMs);
    return {
      verb: single.verb,
      target: single.target ? truncateLabel(single.target, 48) : "",
    };
  }

  if (toolCalls.every(isGitToolOrCommand)) {
    const kinds = toolCalls
      .map((t) => `${t.kind} ${isTerminalToolKind(t.kind) ? extractCommandString(t) : extractTargetFromRawInput(t)}`.toLowerCase());
    const hasDiff = kinds.some((s) => s.includes("diff"));
    const hasStatus = kinds.some((s) => s.includes("status"));
    const hasLog = kinds.some((s) => s.includes("log") || s.includes("history"));
    if (hasDiff && hasStatus) return { verb: "Reviewed Git status & diff", target: "" };
    if (hasDiff && hasLog) return { verb: "Reviewed Git diff & history", target: "" };
    if (hasDiff) return { verb: "Reviewed Git changes", target: "" };
    return { verb: `Checked ${total} Git operations`, target: "" };
  }

  const readNames: string[] = [];
  const searchTerms: string[] = [];
  const editNames: string[] = [];
  const analyzeNames: string[] = [];
  const shellCmds: string[] = [];
  let webCount = 0;
  let taskCount = 0;

  for (const tc of toolCalls) {
    const cat = classifyToolCategory(tc.kind);
    const target = extractTargetFromRawInput(tc);
    const k = (tc.kind || "").toLowerCase();
    if (cat === "read") {
      if (target) {
        const bn = basenameShort(target);
        if (bn && !readNames.includes(bn)) readNames.push(bn);
      }
    } else if (cat === "search") {
      if (target) {
        const shortQ = truncateLabel(target, 28);
        if (shortQ && !searchTerms.includes(shortQ)) searchTerms.push(shortQ);
      }
    } else if (cat === "edit") {
      if (target) {
        const bn = basenameShort(target);
        if (bn && !editNames.includes(bn)) editNames.push(bn);
      }
    } else if (cat === "analyze") {
      if (target) {
        const bn = basenameShort(target);
        if (bn && !analyzeNames.includes(bn)) analyzeNames.push(bn);
      }
    } else if (cat === "terminal") {
      const cmd = extractCommandString(tc);
      if (cmd) shellCmds.push(cmd);
    } else if (k.includes("web") || k.includes("fetch") || k.includes("browser")) {
      webCount += 1;
    } else if (cat === "task") {
      taskCount += 1;
    }
  }

  const readCount = toolCalls.filter((tc) => classifyToolCategory(tc.kind) === "read").length;
  const searchCount = toolCalls.filter((tc) => classifyToolCategory(tc.kind) === "search").length;
  const editCount = toolCalls.filter((tc) => classifyToolCategory(tc.kind) === "edit").length;
  const analyzeCount = toolCalls.filter((tc) => classifyToolCategory(tc.kind) === "analyze").length;
  const terminalCount = toolCalls.filter((tc) => classifyToolCategory(tc.kind) === "terminal").length;

  if (editCount > 0) {
    const firstEdit = editNames[0];
    const editLabel = firstEdit
      ? (editCount === 1 ? `Edited ${firstEdit}` : `Edited ${firstEdit} +${editCount - 1} more`)
      : `Updated ${editCount} ${editCount === 1 ? "file" : "files"}`;
    if (terminalCount > 0) {
      return { verb: `${editLabel} & ran ${terminalCount} ${terminalCount === 1 ? "check" : "checks"}`, target: "" };
    }
    return { verb: editLabel, target: "" };
  }

  if (readCount === total) {
    if (readNames.length === 1) return { verb: `Read ${readNames[0]}`, target: `${total} sections` };
    if (readNames.length === 2) {
      const joined = `${readNames[0]} & ${readNames[1]}`;
      return joined.length <= 44 ? { verb: `Read ${joined}`, target: "" } : { verb: `Read ${readNames[0]} +1 more`, target: "" };
    }
    if (readNames.length >= 3) return { verb: `Read ${readNames[0]} +${readNames.length - 1} more`, target: "" };
    return { verb: `Read ${readCount} files`, target: "" };
  }

  if (searchCount === total) {
    if (searchTerms.length === 1) return { verb: `Searched ${searchTerms[0]}`, target: "" };
    if (searchTerms.length >= 2) return { verb: `Searched ${truncateLabel(searchTerms[0]!, 22)} +${searchTerms.length - 1} more`, target: "" };
    return { verb: `Ran ${searchCount} searches`, target: "" };
  }

  if (analyzeCount === total) {
    if (analyzeNames.length >= 1) {
      return {
        verb: analyzeNames.length === 1 ? `Analyzed ${analyzeNames[0]}` : `Analyzed ${analyzeNames[0]} +${analyzeNames.length - 1} more`,
        target: "",
      };
    }
    return { verb: `Analyzed ${analyzeCount} targets`, target: "" };
  }

  if (readCount + searchCount + analyzeCount === total) {
    if (searchTerms[0] && readCount > 0) {
      return { verb: `Searched ${truncateLabel(searchTerms[0], 20)} & read ${readCount} ${readCount === 1 ? "file" : "files"}`, target: "" };
    }
    if (readNames[0]) return { verb: `Explored ${readNames[0]} +${total - 1} more`, target: "" };
    return { verb: `Explored ${total} codebase items`, target: "" };
  }

  if (terminalCount === total) {
    const intents = new Set(shellCmds.map(classifyShellIntent));
    if (intents.has("test") && intents.has("build")) return { verb: "Ran tests & build checks", target: "" };
    if (intents.has("test")) return { verb: `Ran test checks (${total})`, target: "" };
    if (intents.has("build")) return { verb: `Built & verified (${total})`, target: "" };
    const firstCmd = shellCmds[0] ? truncateLabel(shellCmds[0], 26) : "";
    return firstCmd ? { verb: `Ran ${firstCmd} +${total - 1} more`, target: "" } : { verb: `Executed ${total} commands`, target: "" };
  }

  if ((readCount > 0 || searchCount > 0 || analyzeCount > 0) && terminalCount > 0) {
    const inspectNoun = readNames[0] && readCount === 1 && searchCount === 0
      ? `Checked ${readNames[0]}`
      : readCount > 0
        ? `Inspected ${readCount} ${readCount === 1 ? "file" : "files"}`
        : `Searched codebase`;
    const intents = new Set(shellCmds.map(classifyShellIntent));
    const cmdNoun = intents.has("git") ? "Git diffs" : intents.has("test") ? "tests" : `${terminalCount} ${terminalCount === 1 ? "command" : "commands"}`;
    return { verb: `${inspectNoun} & ran ${cmdNoun}`, target: "" };
  }

  if (webCount > 0) return { verb: `Checked ${webCount} web ${webCount === 1 ? "resource" : "resources"}`, target: "" };
  if (taskCount > 0) return { verb: `Delegated ${taskCount} ${taskCount === 1 ? "task" : "tasks"}`, target: "" };
  return { verb: capitalizedFallback || `Completed ${total} steps`, target: "" };
}

export function formatActivityGroupPresentation(
  toolCalls: readonly ToolCallView[],
  isGroupLive = false,
  parts?: readonly ActivityGroupPartLike[],
  nowMs = Date.now(),
  activeFocus?: string,
  timing?: ActivityGroupTiming,
  livePhase?: AgentPhase,
): ActivityGroupPresentation {
  const total = toolCalls.length;
  const finished = toolCalls.filter((t) => t.status !== "in_progress").length;
  const failedCount = toolCalls.filter((t) => t.status === "failed").length;
  const hasActiveTool = finished < total;
  const isActive = hasActiveTool || isGroupLive;
  const liveThought = extractLiveThoughtPreview(parts);
  const cleanFocus = typeof activeFocus === "string" ? activeFocus.replace(/\s+/g, " ").trim() : "";
  const isGenericThinkingFocus = /^thinking\b/i.test(cleanFocus);
  const elapsedMs = computeGroupElapsedMs(toolCalls, nowMs, timing);
  const categorySummary = summarizeCategoryCounts(toolCalls);
  const capitalizedSummary = categorySummary ? categorySummary.charAt(0).toUpperCase() + categorySummary.slice(1) : "";

  if (isActive && livePhase?.kind === "retrying") {
    return {
      isExplore: false,
      isAnalyze: false,
      isActive: true,
      verb: formatRetryStatusLabel(livePhase, nowMs),
      target: "",
      detailSummary: capitalizedSummary,
      failedCount,
      showProgressRatio: total > 0 && finished < total,
      finished,
      total,
      elapsedMs,
    };
  }

  if (total === 0) {
    const settledElapsed = formatCompactElapsed(elapsedMs);
    const settledThought = summarizeUniqueSettledActivity(toolCalls, nowMs, liveThought, capitalizedSummary);
    return {
      isExplore: false,
      isAnalyze: false,
      isActive,
      verb: isActive ? (cleanFocus && !isGenericThinkingFocus ? cleanFocus : "Thinking") : (settledElapsed ? `Thought for ${settledElapsed}` : settledThought.verb),
      target: isActive ? (cleanFocus && !isGenericThinkingFocus ? "" : liveThought) : "",
      detailSummary: liveThought,
      failedCount: 0,
      showProgressRatio: false,
      finished: 0,
      total: 0,
      elapsedMs,
    };
  }

  if (isActive) {
    let running: ToolCallView | undefined;
    for (let i = toolCalls.length - 1; i >= 0; i--) {
      if (toolCalls[i]?.status === "in_progress") {
        running = toolCalls[i];
        break;
      }
    }
    if (running) {
      const liveCard = formatToolCardPresentation(running, nowMs);
      return {
        isExplore: liveCard.category === "read" || liveCard.category === "search",
        isAnalyze: liveCard.category === "analyze",
        isActive: true,
        verb: liveCard.verb,
        target: liveCard.target || (total > 1 ? `${total} steps` : ""),
        detailSummary: capitalizedSummary,
        failedCount,
        showProgressRatio: finished < total,
        finished,
        total,
        elapsedMs,
      };
    }

    const innerSummary = summarizeUniqueSettledActivity(toolCalls, nowMs, "", capitalizedSummary);
    const base = formatToolGroupPresentation([...toolCalls]);
    const lastPart = parts && parts.length > 0 ? parts[parts.length - 1] : undefined;
    const trailingOpenThought = lastPart?.kind === "thought" && !lastPart.complete ? extractLiveThoughtPreview([lastPart]) : "";

    if (cleanFocus && !isGenericThinkingFocus) {
      return {
        isExplore: base.isExplore,
        isAnalyze: base.isAnalyze,
        isActive: true,
        verb: cleanFocus,
        target: innerSummary.verb !== cleanFocus ? innerSummary.verb : innerSummary.target,
        detailSummary: capitalizedSummary,
        failedCount,
        showProgressRatio: false,
        finished,
        total,
        elapsedMs,
      };
    }

    if (livePhase?.kind === "thinking" || trailingOpenThought) {
      return {
        isExplore: base.isExplore,
        isAnalyze: base.isAnalyze,
        isActive: true,
        verb: innerSummary.verb,
        target: trailingOpenThought ? `Thinking · ${trailingOpenThought}` : "Thinking",
        detailSummary: capitalizedSummary,
        failedCount,
        showProgressRatio: false,
        finished,
        total,
        elapsedMs,
      };
    }

    return {
      isExplore: base.isExplore,
      isAnalyze: base.isAnalyze,
      isActive: true,
      verb: innerSummary.verb,
      target: innerSummary.target || (livePhase?.kind === "explaining" ? "Writing" : ""),
      detailSummary: capitalizedSummary,
      failedCount,
      showProgressRatio: false,
      finished,
      total,
      elapsedMs,
    };
  }

  const base = formatToolGroupPresentation([...toolCalls]);
  const settledUnique = summarizeUniqueSettledActivity(toolCalls, nowMs, liveThought, capitalizedSummary);
  return {
    isExplore: base.isExplore,
    isAnalyze: base.isAnalyze,
    isActive: false,
    verb: settledUnique.verb,
    target: failedCount > 0 ? `${failedCount} failed` : settledUnique.target,
    detailSummary: capitalizedSummary,
    failedCount,
    showProgressRatio: false,
    finished,
    total,
    elapsedMs,
  };
}
