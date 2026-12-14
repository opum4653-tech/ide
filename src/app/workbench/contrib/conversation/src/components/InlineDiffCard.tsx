/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useMemo, useState, type ReactNode } from "react";
import { Spinner } from "@app/ui-primitives";
import { Check, ChevronDown, ChevronRight, Copy, ExternalLink, FileDiff, Undo2 } from "lucide-react";
import { FileIcon } from "@/lib/files/fileIcons";
import { aggregateFileChanges } from "@/lib/files/fileChanges";
import { sessionUndoFile } from "@app/ui-contract/pi-client";
import { useSessionStore, type ToolCallView } from "@app/ui-state/session-store";
import {
  isToolCallUndone,
  normalizeReviewPath,
  useFileReviewStore,
} from "@app/ui-state/file-review-store";
import { extractInlineDiffEntries, type InlineDiffEntry } from "../controller/streamingDiff";

const PREVIEW_LINE_LIMIT = 14;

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
  const ev = new CustomEvent("app:open-diff", {
    cancelable: true,
    detail: { path, sessionId: sessionId ?? undefined, line },
  });
  window.dispatchEvent(ev);
}

function SingleFileDiffCard({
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
  onRewound?: () => void;
  headerActions?: ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [copied, setCopied] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const sessionDecisions = useFileReviewStore((s) => (sessionId ? s.decisionsBySession[sessionId] : undefined));
  const reverted = isToolCallUndone(sessionDecisions, entry.path, tc.toolCallId);

  const hasLongBody = entry.lines.length > PREVIEW_LINE_LIMIT;
  const visibleLines = useMemo(() => {
    if (!hasLongBody || showAll) return entry.lines;
    return entry.lines.slice(0, PREVIEW_LINE_LIMIT);
  }, [entry.lines, hasLongBody, showAll]);

  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation();
    const payload = entry.rawCodeText || entry.lines.map((l) => l.text).join("\n");
    if (!payload || !navigator.clipboard?.writeText) return;
    void navigator.clipboard.writeText(payload).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    });
  };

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

  return (
    <section
      className={rootCls}
      data-testid="inline-diff-card"
      data-toolcall-id={tc.toolCallId}
      data-file-path={entry.path}
      aria-label={`Edited ${entry.basename}`}
    >
      <div className="inline-diff-card__header">
        <div className="inline-diff-card__title-group">
          <FileIcon fileName={entry.basename} className="inline-diff-card__file-icon" />
          <button
            type="button"
            className="inline-diff-card__filename"
            title={entry.path}
            onClick={() => dispatchOpenFile(entry.path, entry.firstChangedLine)}
          >
            {entry.basename}
          </button>
          <button
            type="button"
            className="inline-diff-card__summary-toggle"
            aria-expanded={!collapsed}
            aria-label={collapsed ? `Expand ${entry.basename} diff` : `Collapse ${entry.basename} diff`}
            onClick={() => setCollapsed((v) => !v)}
          >
            {entry.isNew && <span className="inline-diff-card__badge inline-diff-card__badge--new">New</span>}
            {reverted && <span className="inline-diff-card__badge inline-diff-card__badge--reverted">Reverted</span>}
            {(entry.added > 0 || entry.removed > 0) && (
              <span className="inline-diff-card__stats" aria-label={`+${entry.added} -${entry.removed} lines`}>
                {entry.added > 0 && <span className="inline-diff-card__stat-add">+{entry.added}</span>}
                {entry.removed > 0 && <span className="inline-diff-card__stat-del">-{entry.removed}</span>}
              </span>
            )}
            {entry.isStreaming && (
              <span className="inline-diff-card__streaming-label ob-shining-text">
                {entry.isNew ? "Writing" : "Editing"}
              </span>
            )}
          </button>
        </div>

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
            onClick={() => dispatchOpenDiff(entry.path, sessionId, entry.firstChangedLine)}
          >
            <FileDiff size={13} strokeWidth={1.75} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="inline-diff-card__action-btn"
            title={`Open ${entry.basename}`}
            aria-label={`Open ${entry.basename}`}
            onClick={() => dispatchOpenFile(entry.path, entry.firstChangedLine)}
          >
            <ExternalLink size={12} strokeWidth={1.75} aria-hidden="true" />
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
          {entry.lines.length > 0 && (
            <button
              type="button"
              className="inline-diff-card__action-btn"
              title={copied ? "Copied" : "Copy diff"}
              aria-label={copied ? "Copied diff" : "Copy diff"}
              onClick={handleCopy}
            >
              {copied ? <Check size={12} strokeWidth={2} /> : <Copy size={12} strokeWidth={1.75} />}
            </button>
          )}
          {onOpenTool && entry.lines.length === 0 && (
            <button
              type="button"
              className="inline-diff-card__action-btn"
              title="View tool details"
              aria-label="View tool details"
              onClick={() => onOpenTool(tc)}
            >
              <ChevronRight size={13} strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
          {entry.lines.length > 0 && (
            <button
              type="button"
              className="inline-diff-card__action-btn"
              title={collapsed ? "Expand diff" : "Collapse diff"}
              aria-label={collapsed ? "Expand diff" : "Collapse diff"}
              onClick={() => setCollapsed((v) => !v)}
            >
              {collapsed ? <ChevronRight size={13} strokeWidth={1.75} /> : <ChevronDown size={13} strokeWidth={1.75} />}
            </button>
          )}
        </div>
      </div>

      {!collapsed && entry.lines.length > 0 && (
        <div className="inline-diff-card__body">
          <div className="inline-diff-card__code-scroll" role="region" aria-label={`Diff lines for ${entry.basename}`}>
            {visibleLines.map((line, i) => {
              if (line.kind === "hunk") {
                return (
                  <div key={`h-${i}`} className="inline-diff-card__line inline-diff-card__line--hunk">
                    <span className="inline-diff-card__line-num">···</span>
                    <span className="inline-diff-card__line-sign" aria-hidden="true" />
                    <span className="inline-diff-card__line-text" />
                  </div>
                );
              }
              const displayNum =
                line.kind === "del"
                  ? (line.oldLine ?? "")
                  : (line.newLine ?? line.oldLine ?? "");
              const sign = line.kind === "add" ? "+" : line.kind === "del" ? "-" : " ";
              return (
                <div
                  key={`${line.kind}-${i}`}
                  className={`inline-diff-card__line inline-diff-card__line--${line.kind}`}
                >
                  <span className="inline-diff-card__line-num">{displayNum}</span>
                  <span className="inline-diff-card__line-sign" aria-hidden="true">{sign}</span>
                  <span className="inline-diff-card__line-text">{line.text.length > 0 ? line.text : " "}</span>
                </div>
              );
            })}
          </div>
          {hasLongBody && (
            <button
              type="button"
              className="inline-diff-card__expand-footer"
              onClick={() => setShowAll((v) => !v)}
              aria-expanded={showAll}
              aria-label={showAll ? "Show fewer lines" : `Show ${entry.lines.length - PREVIEW_LINE_LIMIT} more lines`}
              title={showAll ? "Show fewer lines" : `Show ${entry.lines.length - PREVIEW_LINE_LIMIT} more lines`}
            >
              <ChevronDown
                size={13}
                strokeWidth={1.85}
                className={showAll ? "inline-diff-card__expand-icon inline-diff-card__expand-icon--flipped" : "inline-diff-card__expand-icon"}
                aria-hidden="true"
              />
            </button>
          )}
        </div>
      )}
    </section>
  );
}

export const InlineDiffCard = memo(function InlineDiffCard({
  tc,
  onOpenTool,
  onToast,
  onRewound,
  headerActions,
}: InlineDiffCardProps) {
  const sessionId = useSessionStore((s) => s.sessionId);
  const entries = useMemo(() => extractInlineDiffEntries(tc), [tc]);

  if (entries.length === 0) return null;

  return (
    <div className="inline-diff-stack">
      {entries.map((entry, idx) => (
        <SingleFileDiffCard
          key={`${tc.toolCallId}:${entry.path}:${idx}`}
          entry={entry}
          failed={tc.status === "failed"}
          sessionId={sessionId}
          tc={tc}
          onOpenTool={onOpenTool}
          onToast={onToast}
          onRewound={onRewound}
          headerActions={idx === 0 ? headerActions : undefined}
        />
      ))}
    </div>
  );
});
