/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp, FileDiff, Maximize2, Minimize2, X } from "lucide-react";
import { Resizable, WorkbenchWatermark } from "@app/primitives";
import { aggregateFileChanges, type FileChange } from "@/lib/files/fileChanges";
import { useSessionStore, type ChatMessage } from "@app/state/sessionStore";
import {
  findDecisionForFile,
  isFileChangePending,
  useFileReviewStore,
} from "@app/state/fileReviewStore";
import {
  acceptAllFileChanges,
  acceptFileChange,
  rejectAllFileChanges,
  rejectFileChange,
} from "../controller/fileReviewActions";
import { FileDiffAccordionRow } from "./FileDiffAccordionRow";

export interface SessionChangesReviewPanelProps {
  open: boolean;
  sessionId?: string;
  cwd?: string;
  messages?: readonly ChatMessage[];
  initialFocusPath?: string | null;
  onClose: () => void;
  onToast?: (msg: string) => void;
}

export function SessionChangesReviewPanel({
  open,
  sessionId,
  cwd,
  messages: propMessages,
  initialFocusPath,
  onClose,
  onToast,
}: SessionChangesReviewPanelProps) {
  const [expandedPath, setExpandedPath] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [wide, setWide] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const storeMessages = useSessionStore((s) => {
    if (!sessionId || sessionId === s.sessionId) return s.messages;
    return s.sessionSlices[sessionId]?.messages ?? [];
  });
  const messages = propMessages ?? storeMessages;

  const summary = useMemo(() => aggregateFileChanges([...messages]), [messages]);
  const sessionDecisions = useFileReviewStore((s) => (sessionId ? s.decisionsBySession[sessionId] : undefined));

  const pendingFiles = useMemo(
    () => summary.files.filter((file) => isFileChangePending(sessionDecisions, file, cwd)),
    [summary.files, sessionDecisions, cwd],
  );

  // Show pending files when reviewing unaccepted edits; fall back to full changed list
  // if opened from an inline card whose changes were already resolved.
  const reviewFiles = pendingFiles.length > 0 ? pendingFiles : summary.files;

  useEffect(() => {
    if (!open) return;
    if (initialFocusPath) {
      const exact = reviewFiles.find(
        (f) => f.path.toLowerCase() === initialFocusPath.toLowerCase(),
      );
      if (exact) {
        setExpandedPath(exact.path);
        return;
      }
    }
    setExpandedPath((prev) => {
      if (prev && reviewFiles.some((f) => f.path === prev)) return prev;
      return reviewFiles[0]?.path ?? null;
    });
  }, [open, initialFocusPath, reviewFiles]);

  if (!open) return null;

  const totalAdded = reviewFiles.reduce((acc, f) => acc + f.added, 0);
  const totalRemoved = reviewFiles.reduce((acc, f) => acc + f.removed, 0);
  const activeIndex = expandedPath ? reviewFiles.findIndex((f) => f.path === expandedPath) : -1;

  const stepFile = (delta: -1 | 1) => {
    if (reviewFiles.length === 0) return;
    const base = activeIndex >= 0 ? activeIndex : 0;
    const nextIdx = (base + delta + reviewFiles.length) % reviewFiles.length;
    setExpandedPath(reviewFiles[nextIdx]?.path ?? null);
  };

  const advanceSelectionAfterResolve = (resolvedPath: string) => {
    const remaining = pendingFiles.filter((f) => f.path !== resolvedPath);
    if (remaining.length === 0) {
      onClose();
      return;
    }
    if (expandedPath === resolvedPath) {
      setExpandedPath(remaining[0]?.path ?? null);
    }
  };

  const handleAcceptOne = async (file: FileChange) => {
    if (!sessionId || busy) return;
    setBusy(true);
    try {
      const res = await acceptFileChange(sessionId, file, cwd);
      if (!res.ok) throw new Error(`Failed to accept ${file.name}`);
      if (mountedRef.current) advanceSelectionAfterResolve(file.path);
    } catch (error) {
      onToast?.(`Accept failed: ${String(error).replace(/^Error:\s*/u, "")}`);
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const handleRejectOne = async (file: FileChange) => {
    if (!sessionId || busy) return;
    setBusy(true);
    try {
      const res = await rejectFileChange(sessionId, file, cwd);
      onToast?.(res.deleted ? `Removed created file ${file.name}` : `Reverted ${file.name}`);
      if (mountedRef.current) advanceSelectionAfterResolve(file.path);
    } catch (error) {
      onToast?.(`Reject failed: ${String(error).replace(/^Error:\s*/u, "")}`);
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const handleAcceptAll = async () => {
    if (!sessionId || busy || pendingFiles.length === 0) return;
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
        if (mountedRef.current) onClose();
      }
    } catch (error) {
      onToast?.(`Accept failed: ${String(error).replace(/^Error:\s*/u, "")}`);
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const handleRejectAll = async () => {
    if (!sessionId || busy || pendingFiles.length === 0) return;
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
        if (mountedRef.current) onClose();
      }
    } catch (error) {
      onToast?.(`Reject failed: ${String(error).replace(/^Error:\s*/u, "")}`);
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  return (
    <Resizable
      edge="left"
      min={400}
      max={960}
      defaultWidth={wide ? 780 : 540}
      key={wide ? "review-wide" : "review-std"}
      storageKey={wide ? undefined : "app.reviewPanel.width"}
      className="session-review-shell"
      handleClassName="session-review-shell__sash"
      handleLabel="Drag to resize changes review"
    >
      <aside
        className="session-review-panel"
        data-testid="session-changes-review-panel"
        aria-label="Review changes"
      >
        <header className="session-review-panel__header">
          <div className="session-review-panel__title-group">
            <FileDiff size={14} strokeWidth={1.75} aria-hidden="true" />
            <span className="session-review-panel__title">Changes</span>
            <span className="session-review-panel__count">
              {reviewFiles.length} {reviewFiles.length === 1 ? "File" : "Files"}
            </span>
            <span className="session-review-panel__stats">
              {totalAdded > 0 && <span className="file-changes-composer-bar__added">+{totalAdded}</span>}
              {totalRemoved > 0 && <span className="file-changes-composer-bar__removed">-{totalRemoved}</span>}
            </span>
          </div>

          <div className="session-review-panel__actions">
            {reviewFiles.length > 1 && (
              <div className="session-review-panel__nav" role="group" aria-label="Navigate changed files">
                <button
                  type="button"
                  className="session-review-panel__close"
                  onClick={() => stepFile(-1)}
                  aria-label="Previous changed file"
                  title="Previous file"
                >
                  <ChevronUp size={14} strokeWidth={1.75} aria-hidden="true" />
                </button>
                <span className="session-review-panel__nav-pos">
                  {activeIndex >= 0 ? activeIndex + 1 : 1}/{reviewFiles.length}
                </span>
                <button
                  type="button"
                  className="session-review-panel__close"
                  onClick={() => stepFile(1)}
                  aria-label="Next changed file"
                  title="Next file"
                >
                  <ChevronDown size={14} strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>
            )}
            {sessionId && pendingFiles.length > 0 && (
              <>
                <button
                  type="button"
                  className="file-changes-composer-bar__keep"
                  disabled={busy}
                  onClick={() => void handleAcceptAll()}
                >
                  {pendingFiles.length > 1 ? "Accept All" : "Accept"}
                </button>
                <button
                  type="button"
                  className="file-changes-composer-bar__undo"
                  disabled={busy}
                  onClick={() => void handleRejectAll()}
                >
                  {pendingFiles.length > 1 ? "Reject All" : "Reject"}
                </button>
              </>
            )}
            <button
              type="button"
              className="session-review-panel__close"
              onClick={() => setWide((w) => !w)}
              aria-label={wide ? "Restore review panel width" : "Widen review panel"}
              title={wide ? "Restore width" : "Expand width"}
              data-testid="session-review-widen"
            >
              {wide ? <Minimize2 size={13} strokeWidth={1.75} aria-hidden="true" /> : <Maximize2 size={13} strokeWidth={1.75} aria-hidden="true" />}
            </button>
            <button
              type="button"
              className="session-review-panel__close"
              onClick={onClose}
              aria-label="Close changes review"
              title="Close"
              data-testid="session-review-close"
            >
              <X size={14} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        </header>

        <div className="session-review-panel__list" data-testid="diff-change-list">
          {reviewFiles.length === 0 ? (
            <WorkbenchWatermark
              surface="review"
              compact
              subtitle="No modified files to review."
            />
          ) : (
            reviewFiles.map((file) => {
              const decision = findDecisionForFile(sessionDecisions, file.path, cwd)?.action;
              const isPending = isFileChangePending(sessionDecisions, file, cwd);
              return (
                <FileDiffAccordionRow
                  key={file.path}
                  file={file}
                  sessionId={sessionId}
                  cwd={cwd}
                  messages={messages}
                  isExpanded={expandedPath === file.path}
                  isPending={isPending}
                  decision={decision}
                  busy={busy}
                  onToggle={() =>
                    setExpandedPath((prev) => (prev === file.path ? null : file.path))
                  }
                  onAccept={(f) => void handleAcceptOne(f)}
                  onReject={(f) => void handleRejectOne(f)}
                />
              );
            })
          )}
        </div>
      </aside>
    </Resizable>
  );
}
