/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, FileDiff } from "lucide-react";

import { FileIcon } from "@/lib/files/fileIcons";
import { aggregateFileChanges } from "@/lib/files/fileChanges";
import {
  sessionFileDecisions,
  sessionKeepFile,
  sessionUndoFile,
} from "@ninide/ui-contract/pi-client";
import type { ChatMessage } from "@ninide/ui-state/session-store";
import { isFileChangePending, useFileReviewStore } from "@ninide/ui-state/file-review-store";

export interface FileChangesComposerBarProps {
  sessionId: string;
  cwd?: string;
  messages: readonly ChatMessage[];
  onRewound?: () => void;
  onOpenFileChanges?: () => void;
  onToast?: (message: string) => void;
}

function buildToolFingerprint(messages: readonly ChatMessage[]): string {
  let acc = "";
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i]!;
    for (let j = 0; j < m.parts.length; j++) {
      const p = m.parts[j]!;
      if (p.kind === "tool_call") {
        acc += `${p.toolCall.toolCallId}:${p.toolCall.status}:${p.toolCall.completedAt ?? 0}:${p.toolCall.content?.length ?? 0};`;
      }
    }
  }
  return acc;
}

function dispatchOpenDiff(path: string, sessionId: string, fallback?: () => void): void {
  const ev = new CustomEvent("ninide:open-diff", {
    cancelable: true,
    detail: { path, sessionId },
  });
  const notCancelled = window.dispatchEvent(ev);
  if (notCancelled && fallback) {
    fallback();
  }
}

export function FileChangesComposerBar({
  sessionId,
  cwd,
  messages,
  onRewound,
  onOpenFileChanges,
  onToast,
}: FileChangesComposerBarProps) {
  void onRewound;
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);

  const isPendingPlaceholder = !sessionId || sessionId.startsWith("__pending_");
  const hydrated = useFileReviewStore(
    (s) => isPendingPlaceholder || Boolean(s.hydratedSessions[sessionId]),
  );
  const sessionDecisions = useFileReviewStore((s) => s.decisionsBySession[sessionId]);

  useEffect(() => {
    setExpanded(false);
    if (!sessionId || sessionId.startsWith("__pending_")) return;
    if (useFileReviewStore.getState().hydratedSessions[sessionId]) return;
    let cancelled = false;
    void sessionFileDecisions(sessionId, cwd)
      .then((res) => {
        if (!cancelled) {
          useFileReviewStore.getState().hydrateSession(sessionId, res.decisions);
        }
      })
      .catch(() => {
        if (!cancelled) {
          useFileReviewStore.getState().hydrateSession(sessionId, []);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [sessionId, cwd]);

  const toolFingerprint = buildToolFingerprint(messages);
  const summary = useMemo(
    () => aggregateFileChanges([...messages]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [toolFingerprint],
  );

  const pendingFiles = useMemo(() => {
    if (!hydrated) return [];
    return summary.files.filter((file) => isFileChangePending(sessionDecisions, file, cwd));
  }, [hydrated, summary.files, sessionDecisions, cwd]);

  if (pendingFiles.length === 0) return null;

  const totalAdded = pendingFiles.reduce((acc, f) => acc + f.added, 0);
  const totalRemoved = pendingFiles.reduce((acc, f) => acc + f.removed, 0);

  const keepAll = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const files = pendingFiles;
      const res = await sessionKeepFile(sessionId, undefined, {
        cwd,
        files: files.map((file) => ({ filePath: file.path, toolCallIds: file.toolCallIds })),
      });
      if (!res.ok) throw new Error("Failed to keep changes");
      useFileReviewStore.getState().recordDecisions(
        sessionId,
        files.map((file) => ({ path: file.path, action: "keep", toolCallIds: file.toolCallIds })),
        cwd,
      );
      window.dispatchEvent(
        new CustomEvent("ninide:file-changes-resolved", {
          detail: { sessionId, path: "*", cwd, action: "keep" },
        }),
      );
      onToast?.("All changes kept");
    } catch (error) {
      onToast?.(`Keep failed: ${String(error).replace(/^Error:\s*/u, "")}`);
    } finally {
      setBusy(false);
    }
  };

  const keepOne = async (file: (typeof pendingFiles)[number]) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await sessionKeepFile(sessionId, file.path, {
        cwd,
        toolCallIds: file.toolCallIds,
      });
      if (!res.ok) throw new Error(`Failed to keep ${file.name}`);
      useFileReviewStore.getState().recordDecisions(
        sessionId,
        [{ path: file.path, action: "keep", toolCallIds: file.toolCallIds }],
        cwd,
      );
      window.dispatchEvent(
        new CustomEvent("ninide:file-changes-resolved", {
          detail: { sessionId, path: file.path, cwd, action: "keep" },
        }),
      );
    } catch (error) {
      onToast?.(`Keep failed: ${String(error).replace(/^Error:\s*/u, "")}`);
    } finally {
      setBusy(false);
    }
  };

  const undoOne = async (file: (typeof pendingFiles)[number]) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await sessionUndoFile(sessionId, file.path, {
        cwd,
        toolCallIds: file.toolCallIds,
      });
      if (!res.ok) {
        throw new Error("No snapshot recorded for this file");
      }
      useFileReviewStore.getState().recordDecisions(
        sessionId,
        [{ path: res.path ?? file.path, action: "undo", toolCallIds: file.toolCallIds }],
        cwd,
      );
      window.dispatchEvent(
        new CustomEvent("ninide:file-changes-resolved", {
          detail: { sessionId, path: file.path, resolvedPath: res.path, cwd, action: "undo" },
        }),
      );
      onToast?.(res.deleted ? `Removed created file ${file.name}` : `Reverted ${file.name}`);
    } catch (error) {
      onToast?.(`Undo failed: ${String(error).replace(/^Error:\s*/u, "")}`);
    } finally {
      setBusy(false);
    }
  };

  const undoAll = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const reverted: Array<(typeof pendingFiles)[number] & { resolvedPath?: string }> = [];
      let failedCount = 0;
      for (const file of pendingFiles) {
        const res = await sessionUndoFile(sessionId, file.path, {
          cwd,
          toolCallIds: file.toolCallIds,
        }).catch(() => ({ ok: false, restored: false, deleted: false, path: undefined }));
        if (res.ok) {
          reverted.push({ ...file, resolvedPath: res.path });
        } else {
          failedCount += 1;
        }
      }
      if (reverted.length === 0) {
        throw new Error("No pre-edit snapshot recorded for pending files");
      }
      useFileReviewStore.getState().recordDecisions(
        sessionId,
        reverted.map((file) => ({
          path: file.resolvedPath ?? file.path,
          action: "undo",
          toolCallIds: file.toolCallIds,
        })),
        cwd,
      );
      window.dispatchEvent(
        new CustomEvent("ninide:file-changes-resolved", {
          detail: {
            sessionId,
            path: failedCount === 0 ? "*" : undefined,
            paths: reverted.map((file) => file.resolvedPath ?? file.path),
            cwd,
            action: "undo",
          },
        }),
      );
      if (failedCount > 0) {
        onToast?.(`Reverted ${reverted.length} file(s); ${failedCount} had no snapshot`);
      } else {
        onToast?.(
          reverted.length === 1
            ? `Reverted ${reverted[0]!.name}`
            : `Reverted ${reverted.length} files`,
        );
      }
    } catch (error) {
      onToast?.(`Undo failed: ${String(error).replace(/^Error:\s*/u, "")}`);
    } finally {
      setBusy(false);
    }
  };

  const handleReview = () => {
    const first = pendingFiles[0];
    if (first) {
      dispatchOpenDiff(first.path, sessionId, onOpenFileChanges);
    } else {
      onOpenFileChanges?.();
    }
  };

  return (
    <div
      className={"file-changes-composer-bar" + (expanded ? " file-changes-composer-bar--open" : "")}
      role="region"
      aria-label="Pending file changes"
      data-testid="file-changes-composer-bar"
    >
      <div className="file-changes-composer-bar__head">
        <button
          type="button"
          className="file-changes-composer-bar__summary"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          title={expanded ? "Collapse modified files" : "Expand modified files"}
        >
          {expanded ? (
            <ChevronDown size={14} strokeWidth={1.85} aria-hidden="true" />
          ) : (
            <ChevronRight size={14} strokeWidth={1.85} aria-hidden="true" />
          )}
          <span>{pendingFiles.length} {pendingFiles.length === 1 ? "File" : "Files"}</span>
          <span className="file-changes-composer-bar__stats">
            {totalAdded > 0 && <span className="file-changes-composer-bar__added">+{totalAdded}</span>}
            {totalRemoved > 0 && <span className="file-changes-composer-bar__removed">-{totalRemoved}</span>}
          </span>
        </button>
        <div className="file-changes-composer-bar__actions">
          <button
            type="button"
            className="file-changes-composer-bar__review"
            onClick={handleReview}
            disabled={busy}
            title="Review modified files"
          >
            <FileDiff size={12} strokeWidth={1.75} aria-hidden="true" />
            <span>Review</span>
          </button>
          <button type="button" className="file-changes-composer-bar__keep" onClick={() => void keepAll()} disabled={busy}>
            Keep
          </button>
          <button type="button" className="file-changes-composer-bar__undo" onClick={() => void undoAll()} disabled={busy}>
            Undo
          </button>
        </div>
      </div>
      {expanded && (
        <div className="file-changes-composer-bar__list">
          {pendingFiles.map((file) => (
            <div className="file-changes-composer-bar__row" key={file.path} title={file.path}>
              <button
                type="button"
                className="file-changes-composer-bar__row-open"
                onClick={() => dispatchOpenDiff(file.path, sessionId, onOpenFileChanges)}
                title={`Review diff: ${file.path}`}
              >
                <FileIcon fileName={file.name} className="file-changes-composer-bar__icon" />
                <span className="file-changes-composer-bar__name">{file.name}</span>
                <span className="file-changes-composer-bar__path-hint">{file.path}</span>
              </button>
              {file.edits > 1 && (
                <span className="file-changes-composer-bar__edits">×{file.edits}</span>
              )}
              <span className="file-changes-composer-bar__row-stats">
                {file.added > 0 && <span className="file-changes-composer-bar__added">+{file.added}</span>}
                {file.removed > 0 && <span className="file-changes-composer-bar__removed">-{file.removed}</span>}
              </span>
              <div className="file-changes-composer-bar__row-actions">
                <button
                  type="button"
                  className="file-changes-composer-bar__row-btn"
                  onClick={() => void keepOne(file)}
                  disabled={busy}
                  title={`Keep ${file.name}`}
                  aria-label={`Keep ${file.name}`}
                >
                  <span className="codicon codicon-check" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="file-changes-composer-bar__row-btn file-changes-composer-bar__row-btn--undo"
                  onClick={() => void undoOne(file)}
                  disabled={busy}
                  title={`Undo ${file.name}`}
                  aria-label={`Undo ${file.name}`}
                >
                  <span className="codicon codicon-discard" aria-hidden="true" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
