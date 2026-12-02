/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState, type ComponentType } from "react";
import { Zap, ChevronDown, ChevronRight } from "lucide-react";
import type { ToolCallCluster } from "@/lib/ui/timelineUtils";
import { ToolCallCard } from "../ToolCallCard";
import type { ToolCallView } from "@ninide/ui-state/session-store";

export type ToolGroupSummaryProps = {
  cluster: Extract<ToolCallCluster, { kind: "parallel" }>;
   
  onOpenTool?: (tc: ToolCallView) => void;
   
  defaultExpanded?: boolean;
};

function summarizeToolCall(tc: ToolCallView): string {
  return tc.title || tc.kind || tc.toolCallId.slice(0, 8);
}

export function ToolGroupSummary({
  cluster,
  onOpenTool,
  defaultExpanded = false,
}: ToolGroupSummaryProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const total = cluster.toolCalls.length;
  const finished = cluster.toolCalls.filter((tc) => tc.status !== "in_progress").length;
  const allDone = finished === total;
  return (
    <div
      className={
        "tool-group-summary" +
        (allDone ? " tool-group-summary--done" : " tool-group-summary--running")
      }
      data-testid="tool-group-summary"
      data-tool-count={total}
      data-tool-ids={cluster.toolCallIds.join(",")}
    >
      <button
        type="button"
        className="tool-group-summary__header"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        aria-label={`${total} tools running in parallel${
          allDone ? " complete" : ` running (${finished}/${total} complete)`
        }`}
      >
        <span className="tool-group-summary__icon" aria-hidden="true">
          {allDone ? <Zap size={12} strokeWidth={1.75} /> : <Zap size={12} strokeWidth={1.75} className="tool-group-summary__icon--active" />}
        </span>
        <span className="tool-group-summary__caret" aria-hidden="true">
          {expanded ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
        </span>
        <span className="tool-group-summary__label">
          {total} tools running in parallel
        </span>
        {!expanded && (
          <span className="tool-group-summary__tools" title={cluster.toolCalls.map(summarizeToolCall).join(" · ")}>
            {cluster.toolCalls.slice(0, 3).map(summarizeToolCall).join(" · ")}
            {total > 3 && ` · +${total - 3}`}
          </span>
        )}
        <span className="tool-group-summary__progress">
          {finished}/{total}
        </span>
      </button>
      {expanded && (
        <ul className="tool-group-summary__list">
          {cluster.toolCalls.map((tc) => (
            <li key={tc.toolCallId} className="tool-group-summary__item">
              <ToolCallCard
                tc={tc}
                expandMode="compact"
                onOpen={onOpenTool ? () => onOpenTool(tc) : undefined}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
