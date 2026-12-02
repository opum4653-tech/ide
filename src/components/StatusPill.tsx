/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useMemo } from "react";
import { phaseLabel, type AgentPhase } from "@/lib/stream/agentPhase";
import { useSessionStore } from "@/stores/sessionStore";

export interface StatusPillProps {

  phase?: AgentPhase;
   
  className?: string;

  showLabel?: boolean;
}

function toneForPhase(phase: AgentPhase): "idle" | "waiting" | "running" | "error" {
  if (!phase || phase.kind === "idle") return "idle";
  if (phase.kind === "waiting_model") return "waiting";
   
  return "running";
}

function renderRunningToolsLabel(phase: Extract<AgentPhase, { kind: "running_tools" }>): string {
  const count = phase.tools.length;
  if (count === 0) return phaseLabel(phase);
  const names = phase.tools.map((t) => t.name);
  const visible = names.slice(0, 3);
  const suffix = names.length > 3 ? ` 等 ${names.length} 个` : "";
  return `运行 ${count} 个工具: ${visible.join(", ")}${suffix}`;
}

function StatusPillInner({ phase: phaseProp, className, showLabel = true }: StatusPillProps) {

  const storePhase = useSessionStore((s) => s.phase);
  const phase = phaseProp ?? storePhase;

  const label = useMemo(() => {
    if (phase && phase.kind === "running_tools") return renderRunningToolsLabel(phase);
    return phaseLabel(phase);
  }, [phase]);

  const tone = toneForPhase(phase);
  const isIdle = tone === "idle";

  return (
    <span
      className={`status-pill status-pill--${tone}${className ? ` ${className}` : ""}`}
      data-tone={tone}
      data-testid="status-pill"
      aria-live="polite"
      aria-atomic="true"

      hidden={isIdle && !showLabel ? true : undefined}
    >
      <span className="status-pill__dot" aria-hidden="true" />
      {showLabel && <span className="status-pill__label">{label}</span>}
    </span>
  );
}

export const StatusPill = memo(StatusPillInner);
