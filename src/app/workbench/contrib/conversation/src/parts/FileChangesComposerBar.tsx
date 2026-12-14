/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, FileDiff } from "lucide-react";

import { FileIcon } from "@/lib/files/fileIcons";
import { aggregateFileChanges } from "@/lib/files/fileChanges";
import { sessionFileDecisions } from "@app/ui-contract/pi-client";
import type { ChatMessage } from "@app/ui-state/session-store";
import { isFileChangePending, useFileReviewStore } from "@app/ui-state/file-review-store";
import {
  acceptAllFileChanges,
  acceptFileChange,
  rejectAllFileChanges,
  rejectFileChange,
} from "../controller/fileReviewActions";

export interface FileChangesComposerBarProps {
  sessionId: string;
  cwd?: string;
  messages: readonly ChatMessage[];
  onRewound?: () => void;
  onOpenFileChanges?: (focusPath?: string) => void;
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

function dispatchOpenDiff(path: string, sessionId: string, onOpenFileChanges?: (focusPath?: string) => void): void {
  if (onOpenFileChanges) {
    onOpenFileChanges(path);
    return;
  }
  const ev = new CustomEvent("app:open-diff", {
    cancelable: true,
    detail: { path, sessionId },
  });
  window.dispatchEvent(ev);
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
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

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

  const acceptAll = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const { acceptedCount, failedCount } = await acceptAllFileChanges({
        sessionId,
        files: pendingFiles,
        cwd,
        isMounted: () => mountedRef.current,
      });
      if (acceptedCount === 0 && failedCount > 0) {
        throw new Error("Failed to accept changes");
      }
      if (failedCount > 0) {
        onToast?.(`Accepted ${acceptedCount} file(s); ${failedCount} failed`);
      } else {
        onToast?.(pendingFiles.length === 1 ? `Accepted ${pendingFiles[0]!.name}` : "All changes accepted");
      }
    } catch (error) {
      onToast?.(`Accept failed: ${String(error).replace(/^Error:\s*/u, "")}`);
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const acceptOne = async (file: (typeof pendingFiles)[number]) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await acceptFileChange(sessionId, file, cwd);
      if (!res.ok) throw new Error(`Failed to accept ${file.name}`);
    } catch (error) {
      onToast?.(`Accept failed: ${String(error).replace(/^Error:\s*/u, "")}`);
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const rejectOne = async (file: (typeof pendingFiles)[number]) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await rejectFileChange(sessionId, file, cwd);
      onToast?.(res.deleted ? `Removed created file ${file.name}` : `Reverted ${file.name}`);
    } catch (error) {
      onToast?.(`Reject failed: ${String(error).replace(/^Error:\s*/u, "")}`);
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const rejectAll = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const { reverted, failedCount } = await rejectAllFileChanges({
        sessionId,
        files: pendingFiles,
        cwd,
        isMounted: () => mountedRef.current,
      });
      if (reverted.length === 0) {
        throw new Error("No pre-edit snapshot recorded for pending files");
      }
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
      onToast?.(`Reject failed: ${String(error).replace(/^Error:\s*/u, "")}`);
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const handleReview = () => {
    const first = pendingFiles[0];
    if (onOpenFileChanges) {
      onOpenFileChanges(first?.path);
    } else if (first) {
      dispatchOpenDiff(first.path, sessionId);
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
            <ChevronDown size={11} strokeWidth={1.85} aria-hidden="true" />
          ) : (
            <ChevronRight size={11} strokeWidth={1.85} aria-hidden="true" />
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
            <FileDiff size={10} strokeWidth={1.75} aria-hidden="true" />
            <span>Review</span>
          </button>
          <button type="button" className="file-changes-composer-bar__keep" onClick={() => void acceptAll()} disabled={busy}>
            {pendingFiles.length > 1 ? "Accept All" : "Accept"}
          </button>
          <button type="button" className="file-changes-composer-bar__undo" onClick={() => void rejectAll()} disabled={busy}>
            {pendingFiles.length > 1 ? "Reject All" : "Reject"}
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
                  onClick={() => void acceptOne(file)}
                  disabled={busy}
                  title={`Accept ${file.name}`}
                  aria-label={`Accept ${file.name}`}
                >
                  <span className="codicon codicon-check" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="file-changes-composer-bar__row-btn file-changes-composer-bar__row-btn--undo"
                  onClick={() => void rejectOne(file)}
                  disabled={busy}
                  title={`Reject ${file.name}`}
                  aria-label={`Reject ${file.name}`}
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
