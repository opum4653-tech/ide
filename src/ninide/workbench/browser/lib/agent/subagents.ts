/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ChatMessage, ToolCallView } from "@ninide/ui-state/session-store";
import type { RunningTask } from "@ninide/shared-types";

export interface SubagentActivity {
   
  id: string;
   
  name: string;
   
  status: "in_progress" | "completed" | "failed";
   
  isSpawn: boolean;
}

export function parseSubagentName(title: string, rawInput?: unknown): string {
  const t = (title || "").trim();
   
  let m = t.match(/spawn\s+subagent\s*[:\uff1a]\s*(.+)/i);
  if (m?.[1]) return m[1].trim();
   
  m = t.match(/^task\s*[:\uff1a]\s*(.+)/i);
  if (m?.[1]) return parseSubagentType(rawInput) ?? m[1].trim();
   
  m = t.match(/^(?:\u4f7f\u7528|\u7528)\s*(.+?)\s*(?:\u6267\u884c|\u5b8c\u6210|\u5904\u7406)/);
  if (m?.[1]) return m[1].trim();
   
  const fromInput = parseSubagentType(rawInput);
  if (fromInput) return fromInput;
  return t.length > 40 ? t.slice(0, 40) + "…" : t || "(subagent)";
}

function parseSubagentType(rawInput?: unknown): string | null {
  if (!rawInput || typeof rawInput !== "object") return null;
  const obj = rawInput as Record<string, unknown>;
  const t = obj.subagent_type ?? obj.subagentType ?? obj.type;
  return typeof t === "string" && t.trim() ? t.trim() : null;
}

export function deriveSubagents(messages: ChatMessage[]): SubagentActivity[] {
  const seen = new Set<string>();
  const out: SubagentActivity[] = [];
  for (const m of messages) {
    for (const p of m.parts) {
      if (p.kind !== "tool_call") continue;
      const tc = p.toolCall;
      const isSpawn = isSubagentTool(tc);
      if (!isSpawn) continue;
      if (seen.has(tc.toolCallId)) continue;
      seen.add(tc.toolCallId);
      out.push({
        id: tc.toolCallId,
        name: parseSubagentName(tc.title, tc.rawInput),
        status: tc.status,
        isSpawn,
      });
    }
  }
  return out;
}

export function isSubagentTool(tc: ToolCallView): boolean {
  const k = (tc.kind || "").toLowerCase();
  if (k === "task" || k === "spawn_subagent") return true;
  if (k.includes("subagent") || k.includes("spawn")) return true;
   
  const title = (tc.title || "").toLowerCase();

  if (title.startsWith("task:") || title.startsWith("task\uff1a")) return true;
  if (title.includes("spawn subagent")) return true;
   
  if (tc.rawInput && typeof tc.rawInput === "object") {
    const obj = tc.rawInput as Record<string, unknown>;
    if ("subagent_type" in obj || "subagentType" in obj) return true;
  }
  return false;
}

export function tasksToActivities(tasks: RunningTask[]): SubagentActivity[] {
  return tasks.map((t) => ({
    id: t.id,
    name: t.description || t.kind || t.id,
    status: taskStatusToToolStatus(t.status),
    isSpawn: false,
  }));
}

export function taskStatusToToolStatus(
  status?: string,
): "in_progress" | "completed" | "failed" {
  const s = (status || "").toLowerCase();
  if (s.includes("fail") || s.includes("error")) return "failed";
  if (s.includes("done") || s.includes("complete") || s.includes("success")) return "completed";
  return "in_progress";
}

export function mergeActivities(
  subagents: SubagentActivity[],
  tasks: SubagentActivity[],
): SubagentActivity[] {
  const seen = new Set<string>();
  const out: SubagentActivity[] = [];
  for (const a of [...subagents, ...tasks]) {
    if (seen.has(a.id)) continue;
    seen.add(a.id);
    out.push(a);
  }
  return out;
}

export function subagentStatusClass(status: string | undefined): string {
  const s = (status ?? "").toLowerCase();
  if (s === "running") return "running";
  if (s === "completed" || s === "done" || s === "success") return "completed";
  if (s === "failed" || s === "error") return "failed";
  if (s === "cancelled" || s === "canceled") return "cancelled";
  return "unknown";
}

export function formatSubagentDuration(ms: number | undefined): string {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) return "—";
  if (ms < 1000) return `${ms}ms`;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}m${rem.toString().padStart(2, "0")}s`;
}

export function shortSubagentId(id: string): string {
  return id.length > 6 ? id.slice(-6) : id;
}

export function activityStats(list: SubagentActivity[]): {
  total: number;
  running: number;
  completed: number;
  failed: number;
} {
  return {
    total: list.length,
    running: list.filter((a) => a.status === "in_progress").length,
    completed: list.filter((a) => a.status === "completed").length,
    failed: list.filter((a) => a.status === "failed").length,
  };
}
