/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useMemo, useState } from "react";
import { X } from "lucide-react";
import { ModalShell } from "@app/dialogs";
import { SkeletonShapeBlock } from "@app/primitives";
import { MonacoDiffView } from "@app/workbench";
import { getEditorDiffData, sessionUndoFile, type EditorDiffData } from "@app/contract/ninsorAgentClient";
import { FileIcon } from "@/lib/files/fileIcons";
import { codeLanguage } from "@app/platform/files/fileKind";
import { aggregateFileChanges, changeStatus } from "@/lib/files/fileChanges";
import type { ChatMessage } from "@app/state/sessionStore";
import { findDecisionForFile, useFileReviewStore } from "@app/state/fileReviewStore";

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
              <span className="file-changes__actions">
                <button
                  type="button"
                  className="file-changes__btn"
                  onClick={() => void openDiff(f.path)}
                >
                  Diff
                </button>
                <button
                  type="button"
                  className={
                    "file-changes__btn file-changes__btn--secondary" +
                    (reverted ? " file-changes__btn--reverted" : "")
                  }
                  disabled={!sessionId || revertingPath === f.path || reverted}
                  onClick={() => void handleRevert(f.path)}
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
              <X size={14} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
          <div className="dialog-message-row">
            <div className="dialog-message-container">
              <h2 className="dialog-message">{diffOpenPath ?? "Diff"}</h2>
              <div className="file-changes__diff-body">
                {diffLoading && <SkeletonShapeBlock shape="diff-lines" count={12} />}
                {diffError && <div role="alert">{diffError}</div>}
                {!diffLoading && !diffError && diffData && (
                  <div className="file-changes__diff-viewer">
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
