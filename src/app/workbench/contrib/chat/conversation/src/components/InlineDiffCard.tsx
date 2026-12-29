/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useMemo, useState, type ReactNode } from "react";
import type { DiffLine } from "@app/platform/files/unifiedDiff";
import { Spinner } from "@app/primitives";
import { ChevronDown, ChevronRight, FileDiff, Undo2 } from "lucide-react";
import { FileIcon } from "@/lib/files/fileIcons";
import { aggregateFileChanges } from "@/lib/files/fileChanges";
import { sessionUndoFile } from "@app/contract/ninsorAgentClient";
import { useSessionStore, type ToolCallView } from "@app/state/sessionStore";
import {
  isToolCallUndone,
  normalizeReviewPath,
  useFileReviewStore,
} from "@app/state/fileReviewStore";
import { extractInlineDiffEntries, type InlineDiffEntry } from "../controller/streamingDiff";

export interface InlineDiffCardProps {
  tc: ToolCallView;
  onOpenTool?: (tc: ToolCallView) => void;
  onToast?: (msg: string) => void;
  onRewound?: () => void;
  headerActions?: ReactNode;
}

function dispatchOpenFile(path: string, line?: number) {
  if (!path) return;
  window.dispatchEvent(new CustomEvent("app:open-file", { detail: { path, line } }));
}

function dispatchOpenDiff(path: string, sessionId?: string | null, line?: number) {
  if (!path) return;
  window.dispatchEvent(
    new CustomEvent("app:open-diff", {
      cancelable: true,
      detail: { path, sessionId: sessionId ?? undefined, line },
    }),
  );
}

function resolveEditVerb(entry: InlineDiffEntry, failed: boolean): string {
  if (failed) return "Failed to edit";
  if (entry.isStreaming) return entry.isNew ? "Creating" : "Editing";
  return entry.isNew ? "Created" : "Edited";
}

function SingleFileEditRow({
  entry,
  failed,
  sessionId,
  tc,
  onOpenTool,
  onToast,
  headerActions,
}: {
  entry: InlineDiffEntry;
  failed: boolean;
  sessionId: string | null;
  tc: ToolCallView;
  onOpenTool?: (tc: ToolCallView) => void;
  onToast?: (msg: string) => void;
  headerActions?: ReactNode;
}) {
  const [undoing, setUndoing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const sessionDecisions = useFileReviewStore((s) => (sessionId ? s.decisionsBySession[sessionId] : undefined));
  const reverted = isToolCallUndone(sessionDecisions, entry.path, tc.toolCallId);

  const verb = resolveEditVerb(entry, failed);

  const previewLines = useMemo<readonly DiffLine[]>(() => {
    if (entry.lines.length > 0) return entry.lines;
    if (!entry.rawCodeText) return [];
    return entry.rawCodeText
      .replace(/\r\n/g, "\n")
      .split("\n")
      .map((text, idx) => ({
        kind: "add",
        newLine: idx + 1,
        text,
      }));
  }, [entry.lines, entry.rawCodeText]);
  const hasPreviewCode = previewLines.length > 0;
  const maxPreviewLines = 120;
  const visiblePreviewLines = previewLines.slice(0, maxPreviewLines);
  const truncatedCount = Math.max(0, previewLines.length - visiblePreviewLines.length);

  const handleUndo = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!sessionId || undoing || reverted || entry.isStreaming) return;
    setUndoing(true);
    try {
      const targetKey = normalizeReviewPath(entry.path);
      const summary = aggregateFileChanges(useSessionStore.getState().messages);
      const matched = summary.files.find((f) => normalizeReviewPath(f.path) === targetKey);
      const toolCallIds = matched?.toolCallIds.length ? matched.toolCallIds : [tc.toolCallId];
      const res = await sessionUndoFile(sessionId, entry.path, { toolCallIds });
      if (!res.ok) {
        onToast?.(`No rewind snapshot recorded for ${entry.basename}`);
        return;
      }
      useFileReviewStore.getState().recordDecisions(
        sessionId,
        [{ path: res.path ?? entry.path, action: "undo", toolCallIds }],
      );
      window.dispatchEvent(
        new CustomEvent("app:file-changes-resolved", {
          detail: { sessionId, path: entry.path, resolvedPath: res.path, action: "undo" },
        }),
      );
      onToast?.(res.deleted ? `Removed created file ${entry.basename}` : `Reverted ${entry.basename}`);
    } catch (err) {
      onToast?.(`Undo failed: ${String(err).replace(/^Error:\s*/u, "")}`);
    } finally {
      setUndoing(false);
    }
  };

  const rootCls = [
    "inline-diff-card",
    entry.isStreaming ? "inline-diff-card--streaming" : "",
    failed ? "inline-diff-card--failed" : "",
    reverted ? "inline-diff-card--reverted" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const hasDiffStats = !failed && (entry.added > 0 || entry.removed > 0);

  return (
    <div
      className={rootCls}
      data-testid="inline-diff-card"
      data-toolcall-id={tc.toolCallId}
      data-file-path={entry.path}
      aria-label={`${verb} ${entry.basename}`}
    >
      <div className="inline-diff-card__header">
        <span className={`inline-diff-card__verb${entry.isStreaming ? " ob-shining-text" : ""}`}>
          {verb}
        </span>

        <button
          type="button"
          className="inline-diff-card__file-btn"
          title={entry.path}
          aria-label={`Open ${entry.basename}`}
          onClick={() => dispatchOpenFile(entry.path, entry.firstChangedLine)}
        >
          <FileIcon fileName={entry.basename} className="inline-diff-card__file-icon" />
          <span className="inline-diff-card__filename">{entry.basename}</span>
        </button>

        {hasDiffStats && (
          <span className="inline-diff-card__stats" aria-label={`+${entry.added} -${entry.removed} lines`}>
            <span className="inline-diff-card__stat-add">+{entry.added}</span>
            <span className="inline-diff-card__stat-del">-{entry.removed}</span>
          </span>
        )}

        {hasPreviewCode && (
          <button
            type="button"
            className="inline-diff-card__toggle-btn"
            aria-label={expanded ? `Hide code changes for ${entry.basename}` : `Show code changes for ${entry.basename}`}
            aria-expanded={expanded}
            title={expanded ? "Hide code changes" : "Preview code changes"}
            onClick={(e) => {
              e.stopPropagation();
              setExpanded((v) => !v);
            }}
          >
            {expanded ? (
              <ChevronDown size={13} strokeWidth={1.85} aria-hidden="true" />
            ) : (
              <ChevronRight size={13} strokeWidth={1.85} aria-hidden="true" />
            )}
          </button>
        )}

        {reverted && <span className="inline-diff-card__badge inline-diff-card__badge--reverted">Reverted</span>}

        <div className="inline-diff-card__actions">
          {entry.isStreaming && (
            <span
              className="chat-card__status-spinner"
              data-testid="inline-diff-running-spinner"
              aria-label="Running"
              title="Running"
            >
              <Spinner size={12} label="Running" />
            </span>
          )}
          {headerActions}
          <button
            type="button"
            className="inline-diff-card__action-btn"
            title="Review diff in editor"
            aria-label={`Review diff for ${entry.basename}`}
            onClick={(e) => {
              e.stopPropagation();
              dispatchOpenDiff(entry.path, sessionId, entry.firstChangedLine);
            }}
          >
            <FileDiff size={13} strokeWidth={1.75} aria-hidden="true" />
          </button>
          {sessionId && !entry.isStreaming && (
            <button
              type="button"
              className="inline-diff-card__action-btn inline-diff-card__action-btn--undo"
              title={reverted ? "Reverted" : `Undo changes to ${entry.basename}`}
              aria-label={`Undo changes to ${entry.basename}`}
              disabled={undoing || reverted}
              onClick={(e) => void handleUndo(e)}
            >
              <Undo2 size={12} strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
          {onOpenTool && entry.lines.length === 0 && (
            <button
              type="button"
              className="inline-diff-card__action-btn"
              title="View tool details"
              aria-label="View tool details"
              onClick={(e) => {
                e.stopPropagation();
                onOpenTool(tc);
              }}
            >
              <ChevronRight size={13} strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {expanded && hasPreviewCode && (
        <div
          className="inline-diff-card__preview"
          data-testid="inline-diff-card-preview"
          onClick={(e) => e.stopPropagation()}
        >
          <pre className="inline-diff-card__code">
            {visiblePreviewLines.map((line, idx) => (
              <div key={idx} className={`diff__line diff__line--${line.kind}`}>
                <span className="diff__line-num">
                  {line.kind === "hunk"
                    ? "···"
                    : line.kind === "del"
                      ? (line.oldLine ?? "")
                      : (line.newLine ?? line.oldLine ?? "")}
                </span>
                <span className="diff__line-prefix">
                  {line.kind === "add" ? "+" : line.kind === "del" ? "-" : " "}
                </span>
                <span className="diff__line-text">{line.text}</span>
              </div>
            ))}
          </pre>
          {truncatedCount > 0 && (
            <button
              type="button"
              className="inline-diff-card__more-btn"
              onClick={() => dispatchOpenFile(entry.path, entry.firstChangedLine)}
            >
              Open full file ({truncatedCount} more {truncatedCount === 1 ? "line" : "lines"})
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export const InlineDiffCard = memo(function InlineDiffCard({
  tc,
  onOpenTool,
  onToast,
  headerActions,
}: InlineDiffCardProps) {
  const sessionId = useSessionStore((s) => s.sessionId);
  const entries = useMemo(() => extractInlineDiffEntries(tc), [tc]);

  if (entries.length === 0) return null;

  return (
    <div className="inline-diff-stack">
      {entries.map((entry, idx) => (
        <SingleFileEditRow
          key={`${tc.toolCallId}:${entry.path}:${idx}`}
          entry={entry}
          failed={tc.status === "failed"}
          sessionId={sessionId}
          tc={tc}
          onOpenTool={onOpenTool}
          onToast={onToast}
          headerActions={idx === 0 ? headerActions : undefined}
        />
      ))}
    </div>
  );
});
