/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useMemo, useState } from "react";
import { Copy } from "lucide-react";

import { FileIcon } from "@/lib/files/fileIcons";
import { aggregateFileChanges } from "@/lib/files/fileChanges";
import { rewindExecute, rewindPoints } from "@ninide/ui-contract/pi-client";
import { invoke } from "@ninide/platform/electron-api";
import type { ChatMessage } from "@ninide/ui-state/session-store";

export interface FileChangesComposerBarProps {
  sessionId: string;
  messages: readonly ChatMessage[];
  onRewound?: () => void;
  onOpenFileChanges?: () => void;
  onToast?: (message: string) => void;
}

export function FileChangesComposerBar({
  sessionId,
  messages,
  onRewound,
  onOpenFileChanges,
  onToast,
}: FileChangesComposerBarProps) {
  const [acceptedSignature, setAcceptedSignature] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => setAcceptedSignature(""), [sessionId]);
  const summary = useMemo(() => aggregateFileChanges([...messages]), [messages]);
  const signature = useMemo(
    () =>
      summary.files
        .map((file) => `${file.path}:${file.added}:${file.removed}:${file.edits}`)
        .join("|"),
    [summary.files],
  );

  if (summary.totalFiles === 0 || (acceptedSignature === signature && signature)) return null;

  const keep = () => setAcceptedSignature(signature);

  const undo = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const points = await rewindPoints(sessionId);
      const filePoint = [...points].reverse().find((point) => point.hasFileChanges);
      const target = filePoint ?? points[points.length - 1];
      if (!target) throw new Error("No file change checkpoint found");
      await rewindExecute(sessionId, target.promptIndex, "files", true);
      setAcceptedSignature(signature);
      onRewound?.();
    } catch (error) {
      onToast?.(`Undo failed: ${String(error).replace(/^Error:\s*/u, "")}`);
    } finally {
      setBusy(false);
    }
  };

  const copySummary = async () => {
    const text = summary.files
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
    <div className="file-changes-composer-bar" role="region" aria-label="Pending file changes">
      <div className="file-changes-composer-bar__head">
        <button
          type="button"
          className="file-changes-composer-bar__summary"
          onClick={onOpenFileChanges}
          title="View file changes"
        >
          <span>{summary.totalFiles} {summary.totalFiles === 1 ? "file" : "files"} changed</span>
          <span className="file-changes-composer-bar__stats">
            <span className="file-changes-composer-bar__added">+{summary.totalAdded}</span>
            <span className="file-changes-composer-bar__removed">-{summary.totalRemoved}</span>
          </span>
        </button>
        <div className="file-changes-composer-bar__actions">
          <button type="button" className="file-changes-composer-bar__keep" onClick={keep} disabled={busy}>
            Keep
          </button>
          <button type="button" className="file-changes-composer-bar__undo" onClick={() => void undo()} disabled={busy}>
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
        {summary.files.slice(0, 8).map((file) => (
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
          </div>
        ))}
      </div>
    </div>
  );
}
