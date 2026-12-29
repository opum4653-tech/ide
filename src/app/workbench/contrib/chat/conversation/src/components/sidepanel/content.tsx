/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useState } from "react";
import { SkeletonShapeBlock, WorkbenchWatermark } from "@app/primitives";
import { Markdown } from "@app/markdown";
import { FilePreview as WorkbenchFilePreview } from "@app/workbench";
import { invoke } from "@app/platform/electronApi";
import {
  detectPreviewKind,
  isTextEditableKind,
  toPreviewDataUrl,
} from "@app/platform/files/fileKind";
import {
  brainArtifactDisplayTitle,
  isBrainArtifactPath,
  readBrainArtifact,
} from "@app/contract/ninsorAgentClient";
import { useT } from "@app/locale/client";
import type { SessionArtifact } from "@/lib/agent/sessionArtifacts";
import type { WorkspaceView } from "@/lib/ui/useUnifiedTabs";
import { ArtifactHistory } from "../../chatview/components/ArtifactHistory";
import { GitDiffView } from "../../chatview/components/GitPanel";
import type { GitStatusState } from "../../chatview/controller/useGitStatus";
import { openPathInCanvas } from "../../canvas/controller/openPath";

export function MainContent({
  view,
  artifacts,
  gitStatus,
  cwd,
  sessionId,
  previewPath,
  selectedArtifactId,
  selectedFilePath,
  browserUrl,
  refreshKey,
  onArtifactSelect,
  onBrowserUrlChange,
  onOpenOs,
  onToast,
  onFileRestored,
}: {
  view: WorkspaceView;
  artifacts: SessionArtifact[];
  gitStatus: GitStatusState | null;
  cwd?: string;
  sessionId?: string;
  previewPath?: string | null;
  selectedArtifactId?: string;
  selectedFilePath?: string;
  browserUrl?: string;
  refreshKey: number;
  onArtifactSelect: (a: SessionArtifact) => void;
  onBrowserUrlChange: (url?: string) => void;
  onOpenOs: (path: string) => void;
  onToast?: (msg: string) => void;
  onFileRestored?: () => void;
}) {
  if (view === "preview") {
    void onBrowserUrlChange;
    return (
      <WorkbenchWatermark
        surface="sidepanel"
        compact
        subtitle="Live Chromium Browser now opens inside the Right Sidebar Browser panel."
        action={
          <button
            type="button"
            className="btn btn--primary btn--sm"
            onClick={() => window.dispatchEvent(new CustomEvent("app:open-right-tool", { detail: { tool: "browser", url: browserUrl } }))}
          >
            Open Built-in Browser
          </button>
        }
      />
    );
  }
  if (view === "fileTree") {
    const filePath = selectedFilePath ?? previewPath ?? null;
    if (!filePath) {
      return (
        <WorkbenchWatermark
          surface="sidepanel"
          compact
          subtitle="Select a file to view its contents."
        />
      );
    }
    return (
      <FilePreview path={filePath} cwd={cwd} onToast={onToast} onOpenOs={() => onOpenOs(filePath)} />
    );
  }
  if (view === "changes") {
    const filePath = selectedArtifactId;
    if (!filePath) {
      return (
        <WorkbenchWatermark
          surface="sidepanel"
          compact
          subtitle="Select a file on the left to view diff."
        />
      );
    }
    return (
      <ChangedFileView
        path={filePath}
        cwd={cwd}
        gitStatus={gitStatus}
        onToast={onToast}
        onOpenOs={() => onOpenOs(filePath)}
      />
    );
  }

  if (view === "artifacts") {
    const id = selectedArtifactId;
    if (!id) {
      return (
        <WorkbenchWatermark
          surface="sidepanel"
          compact
          subtitle="Select an artifact on the left to view content."
        />
      );
    }
    const a = artifacts.find((x) => x.id === id);
    const filePath = a?.path ?? previewPath ?? null;
    if (!filePath) {
      return <WorkbenchWatermark surface="sidepanel" compact subtitle="No file path" />;
    }
    return (
      <div className="tool-side-panel__preview-wrap">
        <ArtifactHistory sessionId={sessionId} path={filePath} onToast={onToast} onRestored={onFileRestored} />
        {a && (
          <button
            type="button"
            className="tool-side-panel__link"
            onClick={() => onArtifactSelect(a)}
            title="View tool calls that produced this file"
          >
            View Linked Tools
          </button>
        )}
        <FilePreview key={refreshKey} path={filePath} cwd={cwd} onToast={onToast} onOpenOs={() => onOpenOs(filePath)} />
      </div>
    );
  }
  return null;
}

function ChangedFileView({
  path,
  cwd,
  gitStatus,
  onToast,
  onOpenOs,
}: {
  path: string;
  cwd?: string;
  gitStatus: GitStatusState | null;
  onToast?: (msg: string) => void;
  onOpenOs: () => void;
}) {
  const t = useT("git.loading");
  const looksAbsolute = path.startsWith("/") || /^[A-Za-z]:[\\/]/.test(path);
  if (cwd && !gitStatus && !looksAbsolute) {
    return <WorkbenchWatermark surface="panel" compact subtitle={t} />;
  }

  const isGitChange = Boolean(
    gitStatus?.isRepo && gitStatus.entries.some((e) => e.path === path),
  );
  if (!isGitChange) {
    return <FilePreview path={path} cwd={cwd} onToast={onToast} onOpenOs={onOpenOs} />;
  }
  return <GitDiffView path={path} cwd={cwd} onToast={onToast} />;
}

function FilePreview({
  path,
  cwd,
  onToast,
  onOpenOs,
}: {
  path: string;
  cwd?: string;
  onToast?: (msg: string) => void;
  onOpenOs: () => void;
}) {
  const [text, setText] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const previewKind = detectPreviewKind(path);
  const isMarkdown = previewKind === "markdown";
  const isBrainDoc = isBrainArtifactPath(path);
  const isRichOrBinary = !isBrainDoc && !isTextEditableKind(previewKind);
  const displayPath = isBrainDoc ? brainArtifactDisplayTitle(path) : path;

  const openInCanvasLabel = useT("conversation.canvas.openInCanvas");
  const openInCanvas = useCallback(() => openPathInCanvas(path, text), [path, text]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErr(null);
    setText(null);
    (async () => {
      try {
        let content = "";
        if (isBrainDoc) {
          content = (await readBrainArtifact(path)).content;
        } else if (previewKind === "binary") {
          content = "";
        } else if (isRichOrBinary) {
          const base64 = await invoke<string>("shellfs:read-file-base64", {
            path,
            cwd: cwd ?? null,
          });
          content = typeof base64 === "string" ? toPreviewDataUrl(path, base64) : "";
        } else {
          content = await invoke<string>("shellfs:read-text", {
            path,
            cwd: cwd ?? null,
            maxBytes: 256 * 1024,
          });
        }
        if (!cancelled) {
          setText(content);
          setLoading(false);
        }
      } catch (e) {
        if (!cancelled) {
          setErr(String(e).replace(/^Error:\s*/, ""));
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [path, cwd, isBrainDoc, previewKind, isRichOrBinary]);

  return (
    <div className="file-preview">
      <div className="file-preview__bar">
        <span className="file-preview__path" title={displayPath}>
          {displayPath}
        </span>
        {!isBrainDoc && (
          <button
            type="button"
            className="file-preview__open"
            data-testid="file-preview-open-canvas"
            onClick={openInCanvas}
            aria-label={openInCanvasLabel}
          >
            {openInCanvasLabel}
          </button>
        )}
        {!isBrainDoc && (
          <button type="button" className="file-preview__open" onClick={onOpenOs}>
            Open Externally
          </button>
        )}
      </div>
      {loading && <SkeletonShapeBlock shape="preview-page" count={6} />}
      {err && (
        <div className="file-preview__err">
          <p>Unable to preview in panel: {err}</p>
          {!isBrainDoc && (
            <button
              type="button"
              className="file-preview__open"
              onClick={() => {
                onOpenOs();
                onToast?.("Attempted to open the file in the default app.");
              }}
            >
              Open in Default App
            </button>
          )}
        </div>
      )}
      {text != null && isRichOrBinary ? (
        <div className="file-preview__body" data-testid="file-preview-media">
          <WorkbenchFilePreview filename={displayPath} content={text} />
        </div>
      ) : text != null && isMarkdown ? (
        <div className="file-preview__editor" data-testid="file-preview-markdown">
          <Markdown complete documentMode>{text}</Markdown>
        </div>
      ) : (
        text != null && <pre className="file-preview__body">{text}</pre>
      )}
    </div>
  );
}
