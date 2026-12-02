/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Clock3, Loader2, MessageSquareText, Pencil, Search, Terminal } from "lucide-react";
import { phaseLabel, type AgentPhase } from "@ninide/agent-rpc/stream/agent-phase";
import { useSessionStore } from "@ninide/ui-state/session-store";

function iconForPhase(phase: AgentPhase) {
  switch (phase.kind) {
    case "thinking":
      return <Clock3 size={13} strokeWidth={1.75} />;
    case "explaining":
      return <MessageSquareText size={13} strokeWidth={1.75} />;
    case "running_command":
      return <Terminal size={13} strokeWidth={1.75} />;
    case "running_tools": {
      const first = phase.tools[0];
      if (first?.category === "search" || first?.category === "read") return <Search size={13} strokeWidth={1.75} />;
      if (first?.category === "edit") return <Pencil size={13} strokeWidth={1.75} />;
      if (first?.category === "terminal") return <Terminal size={13} strokeWidth={1.75} />;
      return <Loader2 size={13} strokeWidth={1.75} />;
    }
    default:
      return <Loader2 size={13} strokeWidth={1.75} />;
  }
}

/**
 * Clean Copilot-style borderless progress row driven exclusively by live AgentPhase transitions:
 * reflects what the agent is genuinely doing ("Working", "Thinking", "Searching", "Editing", "Explaining").
 */
export function LoadingRow({ activeLastPartKind }: { activeLastPartKind?: string } = {}) {
  const phase = useSessionStore((s) => s.phase);
  const resolvedPhase: AgentPhase = phase.kind === "idle" ? { kind: "working" } : phase;
  if (activeLastPartKind === "thought" && resolvedPhase.kind === "thinking") {
    return null;
  }
  const mainText = phaseLabel(resolvedPhase);

  return (
    <div
      className={`chat-card chat-card--${resolvedPhase.kind} chat-card--active`}
      role="status"
      aria-live="polite"
      data-testid="agent-loading-row"
      data-agent-phase={resolvedPhase.kind}
    >
      <div className="chat-card__header">
        <div className="chat-card__toggle">
          <span className="chat-card__icon" aria-hidden="true">
            {iconForPhase(resolvedPhase)}
          </span>
          <span className="chat-card__verb ob-shining-text">{mainText}</span>
        </div>
      </div>
    </div>
  );
}
