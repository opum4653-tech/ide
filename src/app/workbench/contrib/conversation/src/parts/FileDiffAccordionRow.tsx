/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Columns2,
  ExternalLink,
  FileCheck,
  GitCompareArrows,
  History,
  Undo2,
} from "lucide-react";
import { Spinner } from "@app/ui-primitives";
import { MonacoCodePreview, MonacoDiffView } from "@app/ui-workbench";
import { getEditorDiffData, getGitFileDiffContent } from "@app/ui-contract/pi-client";
import { codeLanguage } from "@app/platform/files/file-kind";
import { FileIcon } from "@/lib/files/fileIcons";
import type { ChatMessage } from "@app/ui-state/session-store";
import { changeStatus, type FileChange } from "@/lib/files/fileChanges";
import { extractInlineDiffEntries } from "../controller/streamingDiff";

type DiffViewMode = "old" | "diff" | "new";

const VIEW_MODES: ReadonlyArray<{
  mode: DiffViewMode;
  label: string;
  Icon: typeof GitCompareArrows;
}> = [
  { mode: "old", label: "Before (Old)", Icon: History },
  { mode: "diff", label: "Diff View", Icon: GitCompareArrows },
  { mode: "new", label: "After (New)", Icon: FileCheck },
];

function extractFallbackDiffFromMessages(
  messages: readonly ChatMessage[],
  targetPath: string,
): { before: string; after: string } | null {
  const norm = targetPath.replace(/\\/g, "/").toLowerCase();
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i]!;
    for (let j = msg.parts.length - 1; j >= 0; j--) {
      const part = msg.parts[j]!;
      if (part.kind !== "tool_call") continue;
      const entries = extractInlineDiffEntries(part.toolCall);
      for (const entry of entries) {
        if (entry.path.replace(/\\/g, "/").toLowerCase() === norm) {
          const oldLines: string[] = [];
          const newLines: string[] = [];
          for (const line of entry.lines) {
            if (line.kind === "del") oldLines.push(line.text);
            else if (line.kind === "add") newLines.push(line.text);
            else if (line.kind === "context") {
              oldLines.push(line.text);
              newLines.push(line.text);
            }
          }
          return { before: oldLines.join("\n"), after: newLines.join("\n") };
        }
      }
      for (const content of part.toolCall.content ?? []) {
        if (content.type !== "diff") continue;
        if ((content.diff.path || "").replace(/\\/g, "/").toLowerCase() === norm) {
          if (typeof content.diff.old === "string" || typeof content.diff.new === "string") {
            return { before: content.diff.old ?? "", after: content.diff.new ?? "" };
          }
        }
      }
    }
  }
  return null;
}

export interface FileDiffAccordionRowProps {
  file: FileChange;
  sessionId?: string;
  cwd?: string;
  messages: readonly ChatMessage[];
  isExpanded: boolean;
  isPending: boolean;
  decision?: "keep" | "undo";
  busy: boolean;
  onToggle: () => void;
  onAccept: (file: FileChange) => void;
  onReject: (file: FileChange) => void;
}

export function FileDiffAccordionRow({
  file,
  sessionId,
  cwd,
  messages,
  isExpanded,
  isPending,
  decision,
  busy,
  onToggle,
  onAccept,
  onReject,
}: FileDiffAccordionRowProps) {
  const [viewMode, setViewMode] = useState<DiffViewMode>("diff");
  const [splitView, setSplitView] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [diffData, setDiffData] = useState<{ before: string; after: string } | null>(null);

  useEffect(() => {
    if (!isExpanded) return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    void (async () => {
      try {
        const data = await getEditorDiffData(file.path, sessionId);
        let before = data.before;
        let after = data.after;
        if (!data.hasBaseline && cwd) {
          const gitFallback = await getGitFileDiffContent(cwd, file.path, false).catch(() => null);
          if (gitFallback) {
            before = gitFallback.original;
            after = gitFallback.modified;
          }
        }
        if (!data.hasBaseline && !before && !after) {
          const localFallback = extractFallbackDiffFromMessages(messages, file.path);
          if (localFallback) {
            before = localFallback.before;
            after = localFallback.after;
          }
        }
        if (!cancelled) {
          setDiffData({ before, after });
          setLoading(false);
        }
      } catch (err) {
        const localFallback = extractFallbackDiffFromMessages(messages, file.path);
        if (!cancelled) {
          if (localFallback) {
            setDiffData(localFallback);
            setError(null);
          } else {
            setError(err instanceof Error ? err.message : String(err));
          }
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isExpanded, file.path, sessionId, cwd, messages]);

  const statusKind = changeStatus(file);
  const beforeText = diffData?.before ?? "";
  const afterText = diffData?.after ?? "";
  const isAddedFile = (diffData !== null && beforeText.length === 0) || statusKind === "added";
  const isDeletedFile = (diffData !== null && afterText.length === 0 && beforeText.length > 0) || statusKind === "removed";
  const language = codeLanguage(file.path);

  return (
    <div
      className={
        "session-review-row" +
        (isExpanded ? " session-review-row--open" : "") +
        (decision ? ` session-review-row--${decision}` : "")
      }
      data-testid="session-review-file-row"
      data-file-path={file.path}
    >
      <div className="session-review-row__header">
        <button
          type="button"
          className="session-review-row__toggle"
          aria-expanded={isExpanded}
          onClick={onToggle}
        >
          <span className="session-review-row__icon" aria-hidden="true">
            <FileIcon fileName={file.name} className="session-review-row__file-icon" />
          </span>

          <span className="session-review-row__title-wrap" title={file.path}>
            <span className="session-review-row__name">{file.name}</span>
            <span className="session-review-row__path">{file.path}</span>
          </span>

          <span className="session-review-row__stats">
            {file.added > 0 && <span className="file-changes-composer-bar__added">+{file.added}</span>}
            {file.removed > 0 && <span className="file-changes-composer-bar__removed">-{file.removed}</span>}
          </span>

          {decision && (
            <span className={"session-review-row__badge session-review-row__badge--" + decision}>
              {decision === "keep" ? "Accepted" : "Rejected"}
            </span>
          )}
        </button>

        {isExpanded && !isDeletedFile && (
          <span
            className="session-review-row__modes"
            role="group"
            aria-label={`View mode for ${file.name}`}
          >
            {VIEW_MODES.map(({ mode, label, Icon }) => (
              <button
                key={mode}
                type="button"
                className={
                  "session-review-row__mode-btn" +
                  (viewMode === mode ? " session-review-row__mode-btn--active" : "")
                }
                aria-label={label}
                aria-pressed={viewMode === mode}
                title={label}
                data-testid={`review-view-mode-${mode}`}
                onClick={() => setViewMode(mode)}
              >
                <Icon size={13} strokeWidth={1.75} aria-hidden="true" />
              </button>
            ))}
            {viewMode === "diff" && !isAddedFile && (
              <button
                type="button"
                className={
                  "session-review-row__mode-btn" +
                  (splitView ? " session-review-row__mode-btn--active" : "")
                }
                aria-label={splitView ? "Switch to inline diff" : "Switch to side-by-side diff"}
                aria-pressed={splitView}
                title={splitView ? "Inline diff" : "Side-by-side diff"}
                data-testid="review-toggle-split"
                onClick={() => setSplitView((v) => !v)}
              >
                <Columns2 size={13} strokeWidth={1.75} aria-hidden="true" />
              </button>
            )}
          </span>
        )}

        <button
          type="button"
          className="session-review-row__mode-btn"
          title={`Open ${file.name} in editor`}
          aria-label={`Open ${file.name} in editor`}
          onClick={() =>
            window.dispatchEvent(new CustomEvent("app:open-file", { detail: { path: file.path } }))
          }
        >
          <ExternalLink size={12} strokeWidth={1.75} aria-hidden="true" />
        </button>

        {isPending && (
          <span className="session-review-row__actions">
            <button
              type="button"
              className="file-changes-composer-bar__row-btn"
              disabled={busy}
              onClick={() => onAccept(file)}
              aria-label={`Accept ${file.name}`}
              title={`Accept ${file.name}`}
            >
              <Check size={12} strokeWidth={2} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="file-changes-composer-bar__row-btn file-changes-composer-bar__row-btn--undo"
              disabled={busy}
              onClick={() => onReject(file)}
              aria-label={`Reject ${file.name}`}
              title={`Reject ${file.name}`}
            >
              <Undo2 size={12} strokeWidth={1.85} aria-hidden="true" />
            </button>
          </span>
        )}

        <button
          type="button"
          className="session-review-row__chevron-btn"
          aria-expanded={isExpanded}
          aria-label={isExpanded ? `Collapse ${file.name}` : `Expand ${file.name}`}
          onClick={onToggle}
        >
          {isExpanded ? <ChevronDown size={14} strokeWidth={1.75} aria-hidden="true" /> : <ChevronRight size={14} strokeWidth={1.75} aria-hidden="true" />}
        </button>
      </div>

      {isExpanded && (
        <div className="session-review-row__body" data-testid="session-review-file-body">
          {loading ? (
            <div className="session-review-row__state">
              <Spinner size={16} label={`Loading ${file.name} diff`} />
            </div>
          ) : error ? (
            <div className="session-review-row__state session-review-row__state--error" role="alert">
              {error}
            </div>
          ) : isDeletedFile && viewMode === "diff" && !beforeText ? (
            <div className="session-review-row__state">File was deleted.</div>
          ) : viewMode === "diff" ? (
            <div className="session-review-row__editor">
              <MonacoDiffView
                original={beforeText}
                modified={afterText}
                filename={file.path}
                language={language}
                renderSideBySide={!isAddedFile && !isDeletedFile && splitView}
                hideUnchangedRegions={!isAddedFile && !isDeletedFile}
                compactGutter
                autoHeight
                minHeight={220}
                maxHeight={460}
              />
            </div>
          ) : (
            <div className="session-review-row__single-editor">
              <MonacoCodePreview
                value={viewMode === "old" ? beforeText : afterText}
                language={language}
                filename={file.path}
                readOnly
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
