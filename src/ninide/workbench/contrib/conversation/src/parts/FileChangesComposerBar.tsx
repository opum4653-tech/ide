/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useMemo, useState } from "react";
import { Copy } from "lucide-react";

import { FileIcon } from "@/lib/files/fileIcons";
import { aggregateFileChanges } from "@/lib/files/fileChanges";
import {
  rewindExecute,
  rewindPoints,
  sessionKeepFile,
  sessionUndoFile,
} from "@ninide/ui-contract/pi-client";
import { invoke } from "@ninide/platform/electron-api";
import type { ChatMessage } from "@ninide/ui-state/session-store";

export interface FileChangesComposerBarProps {
  sessionId: string;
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
        acc += `${p.toolCall.toolCallId}:${p.toolCall.status}:${p.toolCall.completedAt ?? 0};`;
      }
    }
  }
  return acc;
}

export function FileChangesComposerBar({
  sessionId,
  messages,
  onRewound,
  onOpenFileChanges,
  onToast,
}: FileChangesComposerBarProps) {
  const [resolvedSignatures, setResolvedSignatures] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setResolvedSignatures({});
  }, [sessionId]);

  const toolFingerprint = buildToolFingerprint(messages);
  const summary = useMemo(
    () => aggregateFileChanges([...messages]),
    [toolFingerprint],
  );

  const pendingFiles = useMemo(
    () =>
      summary.files.filter((file) => {
        const sig = `${file.path}:${file.added}:${file.removed}:${file.edits}`;
        return resolvedSignatures[file.path] !== sig;
      }),
    [summary.files, resolvedSignatures],
  );

  if (pendingFiles.length === 0) return null;

  const totalAdded = pendingFiles.reduce((acc, f) => acc + f.added, 0);
  const totalRemoved = pendingFiles.reduce((acc, f) => acc + f.removed, 0);

  const markResolved = (files: typeof pendingFiles) => {
    setResolvedSignatures((prev) => {
      const next = { ...prev };
      for (const file of files) {
        next[file.path] = `${file.path}:${file.added}:${file.removed}:${file.edits}`;
      }
      return next;
    });
  };

  const keepAll = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await sessionKeepFile(sessionId);
      markResolved(pendingFiles);
      onToast?.("All changes kept");
    } catch {
      markResolved(pendingFiles);
    } finally {
      setBusy(false);
    }
  };

  const keepOne = async (file: (typeof pendingFiles)[number]) => {
    if (busy) return;
    setBusy(true);
    try {
      await sessionKeepFile(sessionId, file.path);
      markResolved([file]);
    } catch {
      markResolved([file]);
    } finally {
      setBusy(false);
    }
  };

  const undoOne = async (file: (typeof pendingFiles)[number]) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await sessionUndoFile(sessionId, file.path);
      if (!res.ok) {
        throw new Error("No snapshot recorded for this file");
      }
      markResolved([file]);
      onToast?.(res.deleted ? `Removed created file ${file.name}` : `Reverted ${file.name}`);
      onRewound?.();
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
      let undoneCount = 0;
      for (const file of pendingFiles) {
        const res = await sessionUndoFile(sessionId, file.path).catch(() => ({ ok: false, restored: false, deleted: false }));
        if (res.ok) undoneCount += 1;
      }
      if (undoneCount === 0) {
        const points = await rewindPoints(sessionId);
        const filePoint = [...points].reverse().find((point) => point.hasFileChanges);
        const target = filePoint ?? points[points.length - 1];
        if (!target) throw new Error("No file change checkpoint found");
        await rewindExecute(sessionId, target.promptIndex, "files", true);
      }
      markResolved(pendingFiles);
      onToast?.("Reverted pending file changes");
      onRewound?.();
    } catch (error) {
      onToast?.(`Undo failed: ${String(error).replace(/^Error:\s*/u, "")}`);
    } finally {
      setBusy(false);
    }
  };

  const copySummary = async () => {
    const text = pendingFiles
      .map((file) => `${file.path} (+${file.added} -${file.removed})`)
      .join("\n");
    try {
      await invoke("clipboard:write-text", text);
      onToast?.("File changes copied");
    } catch {
      try {
        await navigator.clipboard.writeText(text);
        onToast?.("File changes copied");
      } catch {
        onToast?.("Clipboard unavailable");
      }
    }
  };

  return (
    <div className="file-changes-composer-bar" role="region" aria-label="Pending file changes" data-testid="file-changes-composer-bar">
      <div className="file-changes-composer-bar__head">
        <button
          type="button"
          className="file-changes-composer-bar__summary"
          onClick={onOpenFileChanges}
          title="View file changes"
        >
          <span>{pendingFiles.length} {pendingFiles.length === 1 ? "file" : "files"} changed</span>
          <span className="file-changes-composer-bar__stats">
            <span className="file-changes-composer-bar__added">+{totalAdded}</span>
            <span className="file-changes-composer-bar__removed">-{totalRemoved}</span>
          </span>
        </button>
        <div className="file-changes-composer-bar__actions">
          <button type="button" className="file-changes-composer-bar__keep" onClick={() => void keepAll()} disabled={busy}>
            Keep
          </button>
          <button type="button" className="file-changes-composer-bar__undo" onClick={() => void undoAll()} disabled={busy}>
            Undo
          </button>
          <button
            type="button"
            className="file-changes-composer-bar__copy"
            onClick={() => void copySummary()}
            aria-label="Copy file changes"
            title="Copy file changes"
          >
            <Copy size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="file-changes-composer-bar__list">
        {pendingFiles.slice(0, 12).map((file) => (
          <div className="file-changes-composer-bar__row" key={file.path} title={file.path}>
            <FileIcon fileName={file.name} className="file-changes-composer-bar__icon" />
            <span className="file-changes-composer-bar__name">{file.path}</span>
            {file.edits > 1 && (
              <span className="file-changes-composer-bar__edits">×{file.edits}</span>
            )}
            <span className="file-changes-composer-bar__row-stats">
              <span className="file-changes-composer-bar__added">+{file.added}</span>
              <span className="file-changes-composer-bar__removed">-{file.removed}</span>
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
    </div>
  );
}
