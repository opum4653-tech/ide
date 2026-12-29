/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { X } from "lucide-react";
import { WorkbenchWatermark } from "@app/primitives";
import { FileTreeView } from "@app/workbench";
import type { SessionArtifact } from "@/lib/agent/sessionArtifacts";
import { PlanPanel } from "../../parts/PlanPanel";
import { SessionTasksPanel } from "../../parts/SessionTasksPanel";

export function ChatViewToolCards({
  sessionId,
  cwd,
  planOpen,
  onClosePlan,
  tasksOpen,
  onCloseTasks,
  fileTreeOpen,
  onCloseFileTree,
  onSelectFile,
  artifactsOpen,
  onCloseArtifacts,
  artifacts,
  onSelectArtifact,
  onSend,
  onToast,
}: {
  sessionId: string | null;
  cwd?: string;
  planOpen: boolean;
  onClosePlan: () => void;
  tasksOpen: boolean;
  onCloseTasks: () => void;
  fileTreeOpen: boolean;
  onCloseFileTree: () => void;
  onSelectFile: (path: string) => void;
  artifactsOpen: boolean;
  onCloseArtifacts: () => void;
  artifacts: SessionArtifact[];
  onSelectArtifact: (art: SessionArtifact) => void;
  onSend: (text: string) => void;
  onToast?: (msg: string) => void;
}) {
  return (
    <>
      {planOpen && (
        <section className="chatview__tool-card" aria-label="Plan">
          <header className="chatview__tool-card-head">
            <span className="chatview__tool-card-title">Plan</span>
            <button type="button" className="chatview__tool-card-close" aria-label="Close Plan" onClick={onClosePlan}>
              <X size={14} aria-hidden="true" />
            </button>
          </header>
          <div className="chatview__tool-card-body">
            <PlanPanel sessionId={sessionId ?? undefined} onSend={onSend} onToast={onToast} />
          </div>
        </section>
      )}
      {tasksOpen && (
        <section className="chatview__tool-card" aria-label="Tasks">
          <header className="chatview__tool-card-head">
            <span className="chatview__tool-card-title">Tasks</span>
            <button type="button" className="chatview__tool-card-close" aria-label="Close Tasks" onClick={onCloseTasks}>
              <X size={14} aria-hidden="true" />
            </button>
          </header>
          <div className="chatview__tool-card-body">
            <SessionTasksPanel sessionId={sessionId ?? undefined} onToast={onToast} />
          </div>
        </section>
      )}
      {fileTreeOpen && cwd && (
        <section className="chatview__tool-card" aria-label="Files">
          <header className="chatview__tool-card-head">
            <span className="chatview__tool-card-title">Files</span>
            <button type="button" className="chatview__tool-card-close" aria-label="Close Files" onClick={onCloseFileTree}>
              <X size={14} aria-hidden="true" />
            </button>
          </header>
          <div className="chatview__tool-card-body chatview__tool-card-body--tall">
            <FileTreeView rootPath={cwd} onFileSelect={onSelectFile} />
          </div>
        </section>
      )}
      {artifactsOpen && (
        <section className="chatview__tool-card" aria-label="Artifacts">
          <header className="chatview__tool-card-head">
            <span className="chatview__tool-card-title">Artifacts ({artifacts.length})</span>
            <button type="button" className="chatview__tool-card-close" aria-label="Close Artifacts" onClick={onCloseArtifacts}>
              <X size={14} aria-hidden="true" />
            </button>
          </header>
          <div className="chatview__tool-card-body">
            {artifacts.length === 0 ? (
              <div className="chatview__tool-card-empty">
                <WorkbenchWatermark surface="panel" compact subtitle="No artifacts in this session" />
              </div>
            ) : (
              <ul className="chatview__artifact-card-list">
                {artifacts.map((art) => (
                  <li key={art.path}>
                    <button
                      type="button"
                      className="chatview__artifact-card-item"
                      onClick={() => onSelectArtifact(art)}
                    >
                      {art.path.replace(/\\/g, "/").split("/").pop() || art.path}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}
    </>
  );
}
