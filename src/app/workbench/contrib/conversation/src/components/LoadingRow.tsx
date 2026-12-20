/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { ReadingIndicator, Spinner } from "@app/ui-primitives";
import { isMemoryRecallPhase, phaseLabel, type AgentPhase } from "@app/agent-rpc/stream/agent-phase";
import { useSessionStore } from "@app/ui-state/session-store";
import { formatCompactElapsed } from "../controller/toolInvocation";

/**
 * Borderless live progress row matching collapsed ToolGroupCard styling:
 * renders `.ob-shining-text` shimmer across the active focus or AgentPhase label
 * alongside a live elapsed timer when duration reaches 1s+.
 */
export function LoadingRow({
  activeLastPartKind,
  focusLabel,
  startedAt,
  inline = false,
}: {
  activeLastPartKind?: string;
  focusLabel?: string;
  startedAt?: number;
  inline?: boolean;
} = {}) {
  const phase = useSessionStore((s) => s.phase);
  const resolvedPhase: AgentPhase = phase.kind === "idle" ? { kind: "working" } : phase;
  const cleanFocus = typeof focusLabel === "string" ? focusLabel.replace(/\s+/g, " ").trim() : "";
  const [tickNow, setTickNow] = useState(() => Date.now());
  const [fallbackStart] = useState(() => Date.now());

  useEffect(() => {
    const handle = window.setInterval(() => setTickNow(Date.now()), 500);
    return () => window.clearInterval(handle);
  }, []);

  if (!inline && !cleanFocus && activeLastPartKind === "thought" && resolvedPhase.kind === "thinking") {
    return null;
  }

  let mainText: string;
  if (resolvedPhase.kind === "retrying") {
    mainText = phaseLabel(resolvedPhase, tickNow);
  } else if (resolvedPhase.kind === "thinking" || (inline && (resolvedPhase.kind === "working" || resolvedPhase.kind === "waiting_model"))) {
    mainText = cleanFocus && !/^thinking\b/i.test(cleanFocus) ? `Thinking · ${cleanFocus}` : "Thinking";
  } else {
    mainText = cleanFocus || phaseLabel(resolvedPhase, tickNow);
  }

  const originMs = typeof startedAt === "number" && Number.isFinite(startedAt) ? startedAt : fallbackStart;
  const elapsedMs = Math.max(0, tickNow - originMs);
  const elapsedText = resolvedPhase.kind !== "retrying" && elapsedMs >= 1000 ? formatCompactElapsed(elapsedMs) : "";

  const showIndicator = resolvedPhase.kind !== "retrying";
  const showMemoryBook = isMemoryRecallPhase(resolvedPhase);
  const indicatorNode = showMemoryBook ? (
    <ReadingIndicator size={14} label={mainText} />
  ) : (
    <Spinner size={12} label={mainText} />
  );

  if (inline) {
    return (
      <div
        className="chat-card__row chat-card__row--working"
        role="status"
        aria-live="polite"
        data-testid="group-nested-working"
        data-agent-phase={resolvedPhase.kind}
      >
        {showIndicator && (
          <span className="chat-card__icon" aria-hidden="true">
            {indicatorNode}
          </span>
        )}
        <span className="chat-card__label ob-shining-text">
          <span className="chat-card__verb">{mainText}</span>
        </span>
        {elapsedText && (
          <span className="chat-card__duration chat-card__duration--inline">{elapsedText}</span>
        )}
      </div>
    );
  }

  return (
    <div
      className={`chat-card chat-card--group chat-card--${resolvedPhase.kind} chat-card--active`}
      role="status"
      aria-live="polite"
      data-testid={cleanFocus ? "live-focus-row" : "agent-loading-row"}
      data-agent-phase={resolvedPhase.kind}
    >
      <div className="chat-card__header">
        <div className="chat-card__toggle chat-card__toggle--group">
          {showIndicator && (
            <span className="chat-card__icon" aria-hidden="true">
              {indicatorNode}
            </span>
          )}
          <span className="chat-card__label ob-shining-text">
            <span className="chat-card__verb">{mainText}</span>
          </span>
          {elapsedText && (
            <span className="chat-card__duration chat-card__duration--inline">{elapsedText}</span>
          )}
        </div>
      </div>
    </div>
  );
}
