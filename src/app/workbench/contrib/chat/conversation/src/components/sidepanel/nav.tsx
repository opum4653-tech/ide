/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, type ComponentType } from "react";
import path from "path-browserify";
import { localize } from "@app/nls";
import { invoke } from "@app/platform/electronApi";
import { listDir } from "@app/contract/ninsorAgentClient";
import { useSlotComponents } from "@app/runtime/client";
import { useT } from "@app/locale/client";
import { FileTreeView, type FileTreeViewProps } from "@app/workbench";
import { WorkbenchWatermark } from "@app/primitives";
import type { SessionArtifact } from "@/lib/agent/sessionArtifacts";
import type { FileChange } from "@/lib/files/fileChanges";
import type { WorkspaceView } from "@/lib/ui/useUnifiedTabs";
import { GitSection } from "../../chatview/components/GitPanel";
import type { UseGitStatusResult } from "../../chatview/controller/useGitStatus";

export function baseName(filePath: string): string {
  return path.basename(filePath.replace(/\\/g, "/"));
}

export function NavContent({
  view,
  artifacts,
  changes,
  gitStatus,
  cwd,
  selectedArtifactId,
  selectedFilePath,
  onArtifactSelect,
  onFileSelect,
  onToast,
}: {
  view: WorkspaceView;
  artifacts: SessionArtifact[];
  changes: FileChange[];
  gitStatus: UseGitStatusResult;
  cwd?: string;
  sessionId?: string;
  selectedArtifactId?: string;
  selectedFilePath?: string;
  onArtifactSelect: (id?: string) => void;
  onFileSelect: (path?: string) => void;
  onToast?: (msg: string) => void;
  onFileRestored?: () => void;
}) {
  const treeSlot = useSlotComponents("files.tree");
  const SlotTree = (treeSlot[0] as ComponentType<FileTreeViewProps> | undefined) ?? null;
  const slotLoadDir = useCallback((dirPath: string) => listDir(dirPath, cwd), [cwd]);
  const slotReveal = useCallback(
    (targetPath: string) => {
      void invoke("shellfs:reveal", { path: targetPath, cwd: cwd ?? null }).catch(
        (e: unknown) => {
          onToast?.(`Could not reveal this item in File Explorer: ${String(e).replace(/^Error:\s*/, "")}`);
        },
      );
    },
    [cwd, onToast],
  );
  const sessionSectionLabel = useT("git.sessionSection");

  if (view === "artifacts") {
    return (
      <ArtifactsNavList
        artifacts={artifacts}
        selectedId={selectedArtifactId}
        onSelect={(a) => onArtifactSelect(a.id)}
      />
    );
  }
  if (view === "changes") {
    return (
      <>
        <GitSection
          cwd={cwd}
          selectedPath={selectedArtifactId}
          onSelect={(p) => onArtifactSelect(p)}
          onToast={onToast}
          status={gitStatus.status}
          loading={gitStatus.loading}
          error={gitStatus.error}
          onReload={gitStatus.reload}
        />
        <div className="git-panel__group">
          <header className="git-panel__group-head">
            <span>{sessionSectionLabel}</span>
          </header>
          <ChangesNavList
            changes={changes}
            selectedPath={selectedArtifactId}
            onSelect={(p) => onArtifactSelect(p)}
          />
        </div>
      </>
    );
  }
  if (view === "fileTree") {
    const Tree = SlotTree ?? FileTreeView;
    return (
      <Tree
        rootPath={cwd}
        selectedPath={selectedFilePath}
        onFileSelect={(p) => onFileSelect(p)}
        onToast={onToast}
        loadDir={slotLoadDir}
        onReveal={slotReveal}
      />
    );
  }

  return (
    <div className="tool-side-panel__empty">
      {localize("conversation.sidePanel.enterUrlHint", "Enter a URL to preview it on the right.")}
    </div>
  );
}

function ArtifactsNavList({
  artifacts,
  selectedId,
  onSelect,
}: {
  artifacts: SessionArtifact[];
  selectedId?: string;
  onSelect: (a: SessionArtifact) => void;
}) {
  if (artifacts.length === 0) {
    return (
      <WorkbenchWatermark
        surface="panel"
        compact
        subtitle="No artifacts in this conversation yet. Files created or modified by tools will appear here."
      />
    );
  }
  return (
    <ul className="artifacts-list">
      {artifacts.map((a) => (
        <li key={a.id} className="artifacts-list__item">
          <button
            type="button"
            className={
              "artifacts-list__main" +
              (a.id === selectedId ? " artifacts-list__main--active" : "")
            }
            onClick={() => onSelect(a)}
            title={a.path}
          >
            <span className="artifacts-list__name">{baseName(a.path)}</span>
            <span className="artifacts-list__path">{a.path}</span>
            <span className="artifacts-list__meta">
              {a.kind}
              {a.status === "failed" ? " · Failed" : ""}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function ChangesNavList({
  changes,
  selectedPath,
  onSelect,
}: {
  changes: FileChange[];
  selectedPath?: string;
  onSelect: (path: string) => void;
}) {
  if (changes.length === 0) {
    return (
      <WorkbenchWatermark
        surface="panel"
        compact
        subtitle="No file changes in this conversation."
      />
    );
  }
  return (
    <ul className="artifacts-list">
      {changes.map((f) => (
        <li key={f.path} className="artifacts-list__item">
          <button
            type="button"
            className={
              "artifacts-list__main" +
              (f.path === selectedPath ? " artifacts-list__main--active" : "")
            }
            onClick={() => onSelect(f.path)}
            title={f.path}
          >
            <span className="artifacts-list__name">{f.name}</span>
            <span className="artifacts-list__path">{f.path}</span>
            <span className="artifacts-list__meta">
              +{f.added} / -{f.removed}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
