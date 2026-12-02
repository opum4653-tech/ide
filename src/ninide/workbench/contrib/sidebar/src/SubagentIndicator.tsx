/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useState, useCallback } from "react";
import { Check, Circle, LoaderCircle, X } from "lucide-react";
import type { SessionSummary } from "@ninide/shared-types";
import { useSubagentStore, type SubagentRuntime } from "@ninide/ui-state/subagent-store";
import {
  subagentStatusClass,
  formatSubagentDuration,
  shortSubagentId,
} from "@/lib/agent/subagents";

export interface SubagentIndicatorProps {
  parentSessionId: string;
   
  onSelect?: (sessionId: string, cwd?: string) => void;
   
  parentCwd?: string;
}

function SubagentIndicatorInner({ parentSessionId, onSelect, parentCwd }: SubagentIndicatorProps) {
  const subagents = useSubagentStore((s) => s.bySession[parentSessionId] ?? {});
  const ids = Object.keys(subagents);
  const [expanded, setExpanded] = useState(false);

  const running = ids.filter((id) => subagents[id]?.status === "running").length;
  const completed = ids.filter((id) => subagents[id]?.status === "completed").length;
  const failed = ids.filter((id) => subagents[id]?.status === "failed").length;

  const handleToggle = useCallback((e: React.MouseEvent) => {
     
    e.preventDefault();
    e.stopPropagation();
    setExpanded((v) => !v);
  }, []);

  const handleChildClick = useCallback(
    (child: SubagentRuntime) => (e: React.MouseEvent) => {

      if (!child.childSessionId || !onSelect) return;
      e.preventDefault();
      e.stopPropagation();
      onSelect(child.childSessionId, parentCwd ?? "");
    },
    [onSelect, parentCwd],
  );

  if (ids.length === 0) return null;

  return (
    <div
      className={"sidebar__subagent" + (expanded ? " sidebar__subagent--expanded" : "")}
      aria-label={`Subagents: ${ids.length}`}
    >
      <button
        type="button"
        className="sidebar__subagent-toggle"
        onClick={handleToggle}
        aria-expanded={expanded}
        aria-controls={`subagent-list-${parentSessionId}`}
        title={expanded ? "Collapse subagents" : `Expand ${ids.length} subagents`}
      >
        <span className="sidebar__subagent-chevron" aria-hidden="true">
          {expanded ? "▾" : "▸"}
        </span>
        <span className="sidebar__subagent-summary">
          {running > 0 && (
            <span className="sidebar__subagent-stat sidebar__subagent-stat--running">
              <LoaderCircle size={12} aria-hidden="true" /> {running}
            </span>
          )}
          {completed > 0 && (
            <span className="sidebar__subagent-stat sidebar__subagent-stat--completed">
              <Check size={12} aria-hidden="true" /> {completed}
            </span>
          )}
          {failed > 0 && (
            <span className="sidebar__subagent-stat sidebar__subagent-stat--failed">
              <X size={12} aria-hidden="true" /> {failed}
            </span>
          )}
          {running === 0 && completed === 0 && failed === 0 && (
            <span className="sidebar__subagent-stat">{ids.length}</span>
          )}
          <span className="sidebar__subagent-label">Subagents</span>
        </span>
      </button>
      {expanded && (
        <ul className="sidebar__subagent-list" id={`subagent-list-${parentSessionId}`}>
          {ids.map((id) => {
            const sa = subagents[id];
            if (!sa) return null;
            const cls = subagentStatusClass(sa.status);
            return (
              <li key={id} className={`sidebar__subagent-row sidebar__subagent-row--${cls}`}>
                <button
                  type="button"
                  className="sidebar__subagent-row-btn"
                  onClick={handleChildClick(sa)}
                  disabled={!sa.childSessionId}
                  title={
                    sa.childSessionId
                      ? `Open subagent ${sa.description}`
                      : `Subagent ${sa.description} has not created a session`
                  }
                >
                  <span className="sidebar__subagent-glyph" aria-hidden="true">
                    {cls === "running" ? <LoaderCircle size={12} /> :
                      cls === "completed" ? <Check size={12} /> :
                        cls === "failed" ? <X size={12} /> : <Circle size={12} />}
                  </span>
                  <span className="sidebar__subagent-name">
                    {sa.description || sa.subagentType || "Subagent"}
                  </span>
                  {sa.subagentType && sa.description !== sa.subagentType && (
                    <span className="sidebar__subagent-type">{sa.subagentType}</span>
                  )}
                  <span className="sidebar__subagent-meta">
                    <span className="sidebar__subagent-duration">
                      {formatSubagentDuration(sa.durationMs)}
                    </span>
                    <span className="sidebar__subagent-id">#{shortSubagentId(id)}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export const SubagentIndicator = memo(SubagentIndicatorInner);

export interface SessionRowWithSubagentsProps {
  session: SessionSummary;
  isCurrent: boolean;
  onSelect: (sessionId: string, cwd?: string) => void;
  isStreaming?: boolean;
}

import { SessionRow } from "./Sidebar";

function SessionRowWithSubagentsInner(props: SessionRowWithSubagentsProps) {
  return (
    <div className="sidebar__conv-wrap">
      <SessionRow {...props} />
      <SubagentIndicator
        parentSessionId={props.session.sessionId}
        parentCwd={props.session.cwd}
        onSelect={props.onSelect}
      />
    </div>
  );
}

export const SessionRowWithSubagents = memo(SessionRowWithSubagentsInner);
