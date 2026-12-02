/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ToolCallStatus } from "@ninide/shared-types";

export type AgentPhase =
  | { kind: "idle" }
  | { kind: "waiting_model" }
  | { kind: "running_command"; command: string }
  | {
      kind: "running_tools";
      tools: Array<{ id: string; name: string; progress?: string }>;
    };

export const IDLE_PHASE: AgentPhase = { kind: "idle" };

export function phaseReducer(state: AgentPhase, event: AgentPhaseEvent): AgentPhase {
  switch (event.type) {
    case "agent_start":
      return { kind: "waiting_model" };
    case "agent_end":
      return IDLE_PHASE;
    case "tool_start": {
      const tools =
        state.kind === "running_tools"
          ? state.tools.filter((t) => t.id !== event.toolCallId).concat({ id: event.toolCallId, name: event.toolName })
          : [{ id: event.toolCallId, name: event.toolName }];
      return { kind: "running_tools", tools };
    }
    case "tool_update": {
      if (state.kind !== "running_tools") return state;
      const next = state.tools.map((t) =>
        t.id === event.toolCallId ? { ...t, name: event.toolName ?? t.name, progress: event.progress ?? t.progress } : t,
      );
      return { kind: "running_tools", tools: next };
    }
    case "tool_end": {
      if (state.kind !== "running_tools") return state;
      const tools = state.tools.filter((t) => t.id !== event.toolCallId);
      if (tools.length === 0) return { kind: "waiting_model" };
      return { kind: "running_tools", tools };
    }
    case "bash_start":
      return { kind: "running_command", command: event.command };
    case "bash_end":
      return state.kind === "running_command" ? { kind: "waiting_model" } : state;
    case "reset":
      return IDLE_PHASE;
  }
}

export type AgentPhaseEvent =
  | { type: "agent_start" }
  | { type: "agent_end" }
  | { type: "tool_start"; toolCallId: string; toolName: string }
  | { type: "tool_update"; toolCallId: string; toolName?: string; progress?: string }
  | { type: "tool_end"; toolCallId: string; status: ToolCallStatus }
  | { type: "bash_start"; command: string }
  | { type: "bash_end" }
  | { type: "reset" };

export function phaseLabel(phase: AgentPhase): string {
  switch (phase.kind) {
    case "idle":
      return "Idle";
    case "waiting_model":
      return "Waiting for the model";
    case "running_command":
      return `Running command: ${truncate(phase.command, 40)}`;
    case "running_tools":
      if (phase.tools.length === 1) return `Running tool: ${phase.tools[0]?.name ?? "?"}`;
      return `Running ${phase.tools.length} tools`;
  }
}

function truncate(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max - 1)}…`;
}
