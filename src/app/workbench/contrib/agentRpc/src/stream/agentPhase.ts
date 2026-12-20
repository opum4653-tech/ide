/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ToolCallStatus } from "@app/shared-types";

export type PhaseToolCategory = "search" | "read" | "analyze" | "edit" | "terminal" | "tool";

export type AgentPhase =
  | { kind: "idle" }
  | { kind: "working" }
  | { kind: "thinking" }
  | { kind: "explaining" }
  | { kind: "waiting_model" }
  | {
      kind: "retrying";
      attempt: number;
      maxAttempts: number;
      delayMs: number;
      startedAt: number;
      reason?: string;
    }
  | { kind: "running_command"; command: string }
  | {
      kind: "running_tools";
      tools: Array<{ id: string; name: string; category?: PhaseToolCategory; progress?: string }>;
    };

export const IDLE_PHASE: AgentPhase = { kind: "idle" };

const ANALYZE_TOOL_RE =
  /^(workspace_repomap|repomap|projectanalyze|project_analyze|analyze|inspect|fstree|fsstat|fshash|fsdiff|astoutline|astdef|astrefs|astcalls|astfnbody|astrenamepreview|asttypecheck|astimports|astdeadcode|ast_outline|ast_symbols|ast_refs|ast_imports|ast_exports|ast_typecheck|diagtypecheck|diaglint|diagall|diag_typecheck|diag_lint|diag_all|diagnostics|gitstatus|gitdiff|gitlog|gitblame|gitbranches|gitconflicts|gitsearch)$/;

const MEMORY_RECALL_TOOL_RE =
  /^(memory_?recall|memory_?resolve_?uri|history_?search|history_?read|session_?search|knowledge_?search|recall_?memory|context_?recall)$/i;

export function isMemoryRecallToolName(toolName: string): boolean {
  const k = (toolName || "").trim().toLowerCase();
  return Boolean(k) && MEMORY_RECALL_TOOL_RE.test(k);
}

export function isMemoryRecallPhase(phase: AgentPhase): boolean {
  return (
    phase.kind === "running_tools" &&
    phase.tools.some((t) => isMemoryRecallToolName(t.name))
  );
}

export function isAnalyzeToolName(toolName: string): boolean {
  const k = (toolName || "").trim().toLowerCase();
  if (!k) return false;
  return ANALYZE_TOOL_RE.test(k) || k.includes("repomap") || k.includes("analyze");
}

export function classifyPhaseToolCategory(toolName: string): PhaseToolCategory {
  const k = (toolName || "").trim().toLowerCase();
  if (/^(bash|powershell|pwsh|shell|terminal|execute_command|run_terminal_command|executionsubagent)$/.test(k)) {
    return "terminal";
  }
  if (/^(edit|multiedit|write|write_file|edit_file|multi_edit|apply_patch|create_file|insert_edit)$/.test(k) || k.includes("edit") || k.includes("patch")) {
    return "edit";
  }
  if (isAnalyzeToolName(k)) {
    return "analyze";
  }
  if (/^(read|read_file|view|list_dir|ls|taskmanage|todolist|taskset)$/.test(k) || k.includes("read") || k.includes("list")) {
    return "read";
  }
  if (/^(search|searchsubagent|grep|glob|find|web_search|web_fetch)$/.test(k) || k.includes("search") || k.includes("grep") || k.includes("glob")) {
    return "search";
  }
  return "tool";
}

export function phaseReducer(state: AgentPhase, event: AgentPhaseEvent): AgentPhase {
  switch (event.type) {
    case "agent_start":
      return { kind: "working" };
    case "agent_end":
      return IDLE_PHASE;
    case "thought_delta":
      if (state.kind === "running_tools" || state.kind === "running_command") return state;
      return state.kind === "thinking" ? state : { kind: "thinking" };
    case "text_delta":
      if (state.kind === "running_tools" || state.kind === "running_command") return state;
      return state.kind === "explaining" ? state : { kind: "explaining" };
    case "tool_start": {
      const category = classifyPhaseToolCategory(event.toolName);
      const entry = { id: event.toolCallId, name: event.toolName, category };
      const tools =
        state.kind === "running_tools"
          ? state.tools.filter((t) => t.id !== event.toolCallId).concat(entry)
          : [entry];
      return { kind: "running_tools", tools };
    }
    case "tool_update": {
      if (state.kind !== "running_tools") return state;
      const next = state.tools.map((t) =>
        t.id === event.toolCallId
          ? {
              ...t,
              name: event.toolName ?? t.name,
              category: event.toolName ? classifyPhaseToolCategory(event.toolName) : t.category,
              progress: event.progress ?? t.progress,
            }
          : t,
      );
      return { kind: "running_tools", tools: next };
    }
    case "tool_end": {
      if (state.kind !== "running_tools") return state;
      const tools = state.tools.filter((t) => t.id !== event.toolCallId);
      if (tools.length === 0) return { kind: "working" };
      return { kind: "running_tools", tools };
    }
    case "bash_start":
      return { kind: "running_command", command: event.command };
    case "bash_end":
      return state.kind === "running_command" ? { kind: "working" } : state;
    case "retry_start":
      return {
        kind: "retrying",
        attempt: event.attempt,
        maxAttempts: event.maxAttempts,
        delayMs: event.delayMs,
        startedAt: Date.now(),
        ...(event.reason ? { reason: event.reason } : {}),
      };
    case "retry_end":
      return state.kind === "retrying" ? { kind: "working" } : state;
    case "reset":
      return IDLE_PHASE;
  }
}

export type AgentPhaseEvent =
  | { type: "agent_start" }
  | { type: "agent_end" }
  | { type: "thought_delta" }
  | { type: "text_delta" }
  | { type: "tool_start"; toolCallId: string; toolName: string }
  | { type: "tool_update"; toolCallId: string; toolName?: string; progress?: string }
  | { type: "tool_end"; toolCallId: string; status: ToolCallStatus }
  | { type: "bash_start"; command: string }
  | { type: "bash_end" }
  | { type: "retry_start"; attempt: number; maxAttempts: number; delayMs: number; reason?: string }
  | { type: "retry_end" }
  | { type: "reset" };

export function formatRetryStatusLabel(
  phase: Extract<AgentPhase, { kind: "retrying" }>,
  nowMs = Date.now(),
): string {
  const remainingSec = Math.max(0, Math.ceil((phase.startedAt + phase.delayMs - nowMs) / 1000));
  const raw = phase.reason ?? "";
  let prefix = "Connection issue";
  if (/unavailable|overloaded|busy/i.test(raw)) {
    prefix = "Model unavailable";
  } else if (/rate\s*limit|\b429\b/i.test(raw)) {
    prefix = "Rate limited";
  } else if (/mid[- ]stream|stream|disconnect|reset|\b50[234]\b|gateway/i.test(raw)) {
    prefix = "Stream interrupted";
  }
  return `${prefix}, retrying in ${remainingSec}s (attempt ${phase.attempt}/${phase.maxAttempts})`;
}

export function phaseLabel(phase: AgentPhase, nowMs = Date.now()): string {
  switch (phase.kind) {
    case "idle":
      return "Idle";
    case "working":
    case "waiting_model":
      return "Working";
    case "thinking":
      return "Thinking";
    case "explaining":
      return "Writing";
    case "retrying":
      return formatRetryStatusLabel(phase, nowMs);
    case "running_command":
      return `Running ${truncate(phase.command, 44)}`;
    case "running_tools": {
      if (phase.tools.length === 1) {
        const only = phase.tools[0]!;
        const k = only.name.trim().toLowerCase();
        if (k === "bash" || k === "sh" || k === "shell") return "Running Bash";
        if (k === "powershell" || k === "pwsh") return "Running PowerShell";
        if (k === "write" || k === "write_file" || k === "create_file") return "Writing";
        if (k === "web_fetch") return "Fetching web";
        if (k === "web_search") return "Searching web";
        if (k === "scmchanges" || k === "githubrepo") return "Checking Git";
        if (k === "testrun" || k === "run_tests") return "Running tests";
        if (k === "buildrun") return "Building";
        if (k === "lintcheck") return "Linting";
        if (k.startsWith("dbg")) return "Debugging";
        if (isMemoryRecallToolName(k)) return "Recalling memory";
        if (k === "memory") return "Updating memory";
        if (k === "askquestions" || k === "ask_questions") return "Asking question";
        const cat = only.category ?? classifyPhaseToolCategory(only.name);
        if (cat === "analyze") return "Analyzing";
        if (cat === "search") return "Searching";
        if (cat === "read") return "Reading";
        if (cat === "edit") return "Editing";
        if (cat === "terminal") return "Running";
        return `Running ${only.name}`;
      }
      const cats = phase.tools.map((t) => t.category ?? classifyPhaseToolCategory(t.name));
      const allInspect = cats.every((cat) => cat === "analyze" || cat === "search" || cat === "read");
      if (allInspect) {
        if (cats.some((cat) => cat === "analyze")) {
          return `Analyzing ${phase.tools.length} items`;
        }
        return `Exploring ${phase.tools.length} items`;
      }
      return `Running ${phase.tools.length} tools`;
    }
  }
}

function truncate(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max - 1)}…`;
}
