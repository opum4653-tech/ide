/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useSessionStore } from "@/stores/sessionStore";
import type { AgentPhaseEvent } from "@/lib/stream/agentPhase";

export function toPhaseEvent(
  update: { type?: string } & Record<string, unknown>,
): AgentPhaseEvent | null {
  const type = update.type;
  switch (type) {
    case "agent_start":
      return { type: "agent_start" };
    case "agent_end":
      return { type: "agent_end" };
    case "tool_call":
      return {
        type: "tool_start",
        toolCallId: String((update as { toolCallId?: unknown }).toolCallId ?? ""),
        toolName: String((update as { title?: unknown }).title ?? "tool"),
      };
    case "tool_call_update": {

      const statusRaw = (update as { status?: unknown }).status;
      const toolCallId = String((update as { toolCallId?: unknown }).toolCallId ?? "");
      if (statusRaw === "completed" || statusRaw === "failed") {
        return {
          type: "tool_end",
          toolCallId,
          status: statusRaw === "failed" ? "failed" : "completed",
        };
      }

      const progressRaw = (update as { update?: { progress?: unknown } }).update?.progress;
      return {
        type: "tool_update",
        toolCallId,
        progress: typeof progressRaw === "string" ? progressRaw : undefined,
      };
    }
    case "tool_call_end":
      return {
        type: "tool_end",
        toolCallId: String((update as { toolCallId?: unknown }).toolCallId ?? ""),
        status: "completed",
      };
    case "bash_start":
      return {
        type: "bash_start",
        command: String((update as { command?: unknown }).command ?? ""),
      };
    case "bash_end":
      return { type: "bash_end" };

    case "usage_update": {
      const errMsg = (update as { errorMessage?: unknown }).errorMessage;
      if (typeof errMsg === "string" && errMsg.length > 0) {
        return { type: "reset" };
      }
      return null;
    }
    default:
      return null;
  }
}

export function dispatchPhaseEvent(event: AgentPhaseEvent): void {
  useSessionStore.getState().applyPhaseEvent(event);
}
