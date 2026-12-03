/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";
import { Check, ChevronDown, ChevronRight, GitBranch, RefreshCw, ScanSearch } from "lucide-react";
import { piAnalyzeWorkspace } from "@ninide/ui-contract/pi-client";
import { normalizeProjectAnalysisKey, useProjectAnalysisStore } from "@ninide/ui-state/project-analysis-store";

export interface ProjectAnalysisBannerProps {
  workspaceCwd?: string | null;
}

export function ProjectAnalysisBanner({ workspaceCwd }: ProjectAnalysisBannerProps) {
  const [expanded, setExpanded] = useState(false);
  const key = workspaceCwd ? normalizeProjectAnalysisKey(workspaceCwd) : "";
  const snapshot = useProjectAnalysisStore((s) => (key ? s.byCwd[key] ?? null : null));
  const markAnalyzing = useProjectAnalysisStore((s) => s.markAnalyzing);
  const applySnapshot = useProjectAnalysisStore((s) => s.applySnapshot);

  if (!workspaceCwd || !snapshot || snapshot.phase === "idle") {
    return null;
  }

  const handleReanalyze = () => {
    markAnalyzing(workspaceCwd, snapshot.projectName);
    void piAnalyzeWorkspace(workspaceCwd, true)
      .then((next) => applySnapshot(next))
      .catch(() => undefined);
  };

  const isAnalyzing = snapshot.phase === "analyzing";
  const isError = snapshot.phase === "error";
  const topLangs = snapshot.languages.slice(0, 3).map((l) => l.name).join(", ");
  const topStack = snapshot.stack.slice(0, 3).join(" · ");

  return (
    <div
      className={
        "chatview__project-analysis" +
        (isAnalyzing ? " chatview__project-analysis--busy" : "") +
        (isError ? " chatview__project-analysis--error" : "")
      }
      role="status"
      aria-live="polite"
      data-analysis-phase={snapshot.phase}
    >
      <div className="chatview__project-analysis-row">
        <button
          type="button"
          className="chatview__project-analysis-toggle"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          title={workspaceCwd}
        >
          <span className="chatview__project-analysis-icon" aria-hidden="true">
            {isAnalyzing ? (
              <ScanSearch size={13} strokeWidth={1.9} />
            ) : (
              <Check size={13} strokeWidth={2.2} />
            )}
          </span>
          <span className={isAnalyzing ? "ob-shining-text chatview__project-analysis-verb" : "chatview__project-analysis-verb"}>
            {isAnalyzing ? "Analyzing" : isError ? "Analysis failed" : "Analyzed"}
          </span>
          <span className="chatview__project-analysis-name">{snapshot.projectName}</span>
          {!isAnalyzing && !isError && (
            <span className="chatview__project-analysis-meta">
              {snapshot.fileCount}{snapshot.truncated ? "+" : ""} files
              {topStack ? ` · ${topStack}` : topLangs ? ` · ${topLangs}` : ""}
            </span>
          )}
          {snapshot.git && !isAnalyzing && (
            <span className="chatview__project-analysis-git">
              <GitBranch size={11} strokeWidth={1.85} aria-hidden="true" />
              <span>{snapshot.git.branch}</span>
              {snapshot.git.dirtyCount > 0 ? <span>({snapshot.git.dirtyCount})</span> : null}
            </span>
          )}
          {!isAnalyzing && (
            <span className="chatview__project-analysis-caret" aria-hidden="true">
              {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            </span>
          )}
        </button>

        <button
          type="button"
          className="chatview__project-analysis-refresh"
          onClick={handleReanalyze}
          disabled={isAnalyzing}
          title={isAnalyzing ? "Analyzing workspace…" : "Re-analyze workspace"}
          aria-label="Re-analyze workspace"
        >
          <RefreshCw size={12} strokeWidth={1.85} className={isAnalyzing ? "chatview__project-analysis-spin" : undefined} />
        </button>
      </div>

      {expanded && !isAnalyzing && (
        <div className="chatview__project-analysis-details">
          {isError ? (
            <span>{snapshot.error || "Unable to scan workspace directory."}</span>
          ) : (
            <>
              <span>
                {snapshot.fileCount}{snapshot.truncated ? "+" : ""} files across {snapshot.dirCount} folders ({snapshot.durationMs}ms)
              </span>
              {snapshot.languages.length > 0 && (
                <span>
                  Languages: {snapshot.languages.map((l) => `${l.name} (${l.count})`).join(", ")}
                </span>
              )}
              {snapshot.packageManager && <span>Package manager: {snapshot.packageManager}</span>}
              {snapshot.entrypoints.length > 0 && (
                <span>Entrypoints: {snapshot.entrypoints.slice(0, 5).join(", ")}</span>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
