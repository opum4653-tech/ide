/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { phaseLabel, type AgentPhase } from "@ninide/agent-rpc/stream/agent-phase";
import { useSessionStore } from "@ninide/ui-state/session-store";

/**
 * Clean Copilot-style borderless progress row driven exclusively by live AgentPhase transitions:
 * uses the official VS Code spinning codicon (`codicon-loading codicon-modifier-spin`)
 * alongside `.ob-shining-text` shimmer ("Working", "Thinking", "Searching", "Editing", "Explaining").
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
            <span className="codicon codicon-loading codicon-modifier-spin" />
          </span>
          <span className="chat-card__verb ob-shining-text">{mainText}</span>
        </div>
      </div>
    </div>
  );
}
