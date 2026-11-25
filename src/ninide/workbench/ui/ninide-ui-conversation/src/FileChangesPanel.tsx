 





import { useMemo } from "react";
import { FileIcon } from "@/lib/files/file-icons";
import { aggregateFileChanges, changeStatus } from "@/lib/files/file-changes";
import type { ChatMessage } from "@/stores/session-store";

interface FileChangesPanelProps {
  messages: ChatMessage[];
}

export function FileChangesPanel({ messages }: FileChangesPanelProps) {
  const summary = useMemo(() => aggregateFileChanges(messages), [messages]);
  if (summary.totalFiles === 0) return null;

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
        {summary.files.map((f) => (
          <li
            key={f.path}
            className={"file-changes__row file-changes__row--" + changeStatus(f)}
            title={f.path}
          >
            <FileIcon fileName={f.name} className="file-changes__icon" />
            <span className="file-changes__name">{f.name}</span>
            {f.edits > 1 && (
              <span className="file-changes__edits" title={`${f.edits} edits`}>
                ×{f.edits}
              </span>
            )}
            <span className="file-changes__stats">
              <span className="file-changes__added">+{f.added}</span>
              <span className="file-changes__removed">-{f.removed}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
