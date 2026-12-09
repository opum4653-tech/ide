/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useMemo, useState } from "react";
import { ModalShell } from "@app/ui-dialogs";
import { MonacoDiffView } from "@app/ui-workbench";
import { getEditorDiffData, sessionUndoFile, type EditorDiffData } from "@app/ui-contract/pi-client";
import { FileIcon } from "@/lib/files/fileIcons";
import { codeLanguage } from "@app/platform/files/file-kind";
import { aggregateFileChanges, changeStatus } from "@/lib/files/fileChanges";
import type { ChatMessage } from "@app/ui-state/session-store";
import { findDecisionForFile, useFileReviewStore } from "@app/ui-state/file-review-store";

interface FileChangesPanelProps {
  messages: ChatMessage[];
  sessionId?: string;
  cwd?: string;
}

export function FileChangesPanel({ messages, sessionId, cwd }: FileChangesPanelProps) {
  const summary = useMemo(() => aggregateFileChanges(messages), [messages]);
  const [diffOpenPath, setDiffOpenPath] = useState<string | null>(null);
  const [diffData, setDiffData] = useState<EditorDiffData | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);
  const [diffError, setDiffError] = useState<string | null>(null);
  const [revertingPath, setRevertingPath] = useState<string | null>(null);
  const sessionDecisions = useFileReviewStore((s) => (sessionId ? s.decisionsBySession[sessionId] : undefined));

  if (summary.totalFiles === 0) return null;

  const isPathReverted = (path: string) =>
    findDecisionForFile(sessionDecisions, path, cwd)?.action === "undo";

  const openDiff = async (path: string) => {
    setDiffOpenPath(path);
    setDiffData(null);
    setDiffError(null);
    setDiffLoading(true);
    try {
      const data = await getEditorDiffData(path, sessionId);
      setDiffData(data);
    } catch (err) {
      setDiffError(err instanceof Error ? err.message : String(err));
    } finally {
      setDiffLoading(false);
    }
  };

  const handleRevert = async (path: string) => {
    if (!sessionId) return;
    setRevertingPath(path);
    setDiffError(null);
    try {
      const matched = summary.files.find((f) => f.path === path);
      const res = await sessionUndoFile(sessionId, path, {
        cwd,
        toolCallIds: matched?.toolCallIds,
      });
      if (!res.ok) {
        throw new Error("No snapshot recorded for this file");
      }
      useFileReviewStore.getState().recordDecisions(
        sessionId,
        [{ path: res.path ?? path, action: "undo", toolCallIds: matched?.toolCallIds }],
        cwd,
      );
      window.dispatchEvent(
        new CustomEvent("app:file-changes-resolved", {
          detail: { sessionId, path, resolvedPath: res.path, cwd, action: "undo" },
        }),
      );
      if (diffOpenPath === path) setDiffOpenPath(null);
    } catch (err) {
      setDiffError(err instanceof Error ? err.message : String(err));
    } finally {
      setRevertingPath(null);
    }
  };

  return (
    <div className="file-changes" role="region" aria-label="File changes">
      <div className="file-changes__head">
        <span className="file-changes__title">File changes</span>
        <span className="file-changes__summary">
          {summary.totalFiles} {summary.totalFiles === 1 ? "file" : "files"} ·{" "}
          <span className="file-changes__added">+{summary.totalAdded}</span>{" "}
          <span className="file-changes__removed">-{summary.totalRemoved}</span>
        </span>
      </div>
      <ul className="file-changes__list">
        {summary.files.map((f) => {
          const reverted = isPathReverted(f.path);
          return (
            <li
              key={f.path}
              className={"file-changes__row file-changes__row--" + changeStatus(f)}
              title={f.path}
            >
              <FileIcon fileName={f.name} className="file-changes__icon" />
              <span className="file-changes__name">
                {f.name}
                {reverted ? " (reverted)" : ""}
              </span>
              {f.edits > 1 && (
                <span className="file-changes__edits" title={`${f.edits} edits`}>
                  ×{f.edits}
                </span>
              )}
              <span className="file-changes__stats">
                <span className="file-changes__added">+{f.added}</span>
                <span className="file-changes__removed">-{f.removed}</span>
              </span>
              <span style={{ display: "inline-flex", gap: "var(--wb-control-gap)", flexWrap: "nowrap" }}>
                <button
                  type="button"
                  onClick={() => void openDiff(f.path)}
                  style={{
                    padding: "2px 6px",
                    borderRadius: "var(--wb-radius-sm)",
                    border: "1px solid var(--wb-border-default)",
                    background: "var(--wb-bg-tertiary)",
                    color: "var(--wb-text-strong)",
                    fontSize: "var(--wb-font-size-xs)",
                    cursor: "pointer",
                  }}
                >
                  Diff
                </button>
                <button
                  type="button"
                  disabled={!sessionId || revertingPath === f.path || reverted}
                  onClick={() => void handleRevert(f.path)}
                  style={{
                    padding: "2px 6px",
                    borderRadius: "var(--wb-radius-sm)",
                    border: "1px solid var(--wb-border-default)",
                    background: "transparent",
                    color: reverted ? "var(--wb-text-light)" : "var(--wb-text-strong)",
                    fontSize: "var(--wb-font-size-xs)",
                    cursor: !sessionId || reverted ? "default" : "pointer",
                  }}
                >
                  {revertingPath === f.path ? "…" : reverted ? "Reverted" : "Revert"}
                </button>
              </span>
            </li>
          );
        })}
      </ul>

      <ModalShell
        open={diffOpenPath !== null}
        size="xl"
        variant="wide"
        ariaLabel={diffOpenPath ? `File diff: ${diffOpenPath}` : "File diff"}
        onClose={() => setDiffOpenPath(null)}
      >
        <div className="monaco-dialog-box" data-testid="file-diff-dialog">
          <div className="dialog-toolbar-row">
            <button
              type="button"
              className="request-modal__close"
              onClick={() => setDiffOpenPath(null)}
              aria-label="Close"
            >
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M6 6 L18 18" />
                <path d="M18 6 L6 18" />
              </svg>
            </button>
          </div>
          <div className="dialog-message-row">
            <div className="dialog-message-container">
              <h2 className="dialog-message">{diffOpenPath ?? "Diff"}</h2>
              <div style={{ marginTop: 12 }}>
                {diffLoading && <div>Loading diff…</div>}
                {diffError && <div role="alert">{diffError}</div>}
                {!diffLoading && !diffError && diffData && (
                  <div style={{ height: 420, width: "100%" }}>
                    <MonacoDiffView
                      original={diffData.before}
                      modified={diffData.after}
                      filename={diffData.path}
                      language={codeLanguage(diffData.path)}
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
          <div className="dialog-buttons-row">
            <div className="dialog-buttons">
              {diffOpenPath && (
                <button
                  type="button"
                  className="btn btn--ghost"
                  disabled={!sessionId || revertingPath === diffOpenPath || isPathReverted(diffOpenPath)}
                  onClick={() => void handleRevert(diffOpenPath)}
                >
                  {revertingPath === diffOpenPath ? "Reverting…" : "Revert File"}
                </button>
              )}
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => setDiffOpenPath(null)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      </ModalShell>
    </div>
  );
}
