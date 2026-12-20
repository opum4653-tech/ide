/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useState } from "react";
import {
  ChevronDown,
  GitBranch,
  History,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { DropdownMenu } from "@app/ui-primitives";
import { invoke } from "@app/platform/electron-api";
import { useSessionsStore } from "@/stores/sessionsStore";
import { useWorkspaceTabsStore } from "@app/editor/workspaceTabsController";
import { useLiveStatusStore } from "@app/ui-state/live-status-store";
import { useSessionStore } from "@app/ui-state/session-store";
import type { GitStatusView } from "./rightSidebarController";

interface CheckpointMeta {
  id: string;
  label: string;
  createdAt: string;
  fileCount: number;
}

export function RightChangesPanel({ cwd }: { cwd?: string }) {
  const sessionId = useSessionsStore((s) => s.currentSessionId);
  const openDiff = useWorkspaceTabsStore((s) => s.openDiff);
  const gitVersion = useLiveStatusStore((s) => s.gitVersion);
  const fsVersion = useLiveStatusStore((s) => s.fsVersion);
  const artifactVersion = useSessionStore((s) => s.artifactVersion);

  const [status, setStatus] = useState<GitStatusView | null>(null);
  const [loading, setLoading] = useState(false);
  const [branches, setBranches] = useState<string[]>([]);
  const [branchMenuOpen, setBranchMenuOpen] = useState(false);
  const [commitMsg, setCommitMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [checkpoints, setCheckpoints] = useState<CheckpointMeta[]>([]);

  const refresh = useCallback(async () => {
    if (!cwd) {
      setStatus(null);
      return;
    }
    setLoading(true);
    try {
      const [st, br] = await Promise.all([
        invoke<GitStatusView>("git:status", { cwd }).catch(() => null),
        invoke<{ branches?: string[] }>("git:branches", { cwd }).catch(() => ({ branches: [] })),
      ]);
      setStatus(st);
      setBranches(br?.branches ?? []);
      if (sessionId) {
        const cp = await invoke<{ checkpoints?: CheckpointMeta[] }>("checkpoint:list", {
          sessionId,
        }).catch(() => ({ checkpoints: [] }));
        setCheckpoints(cp?.checkpoints ?? []);
      } else {
        setCheckpoints([]);
      }
    } finally {
      setLoading(false);
    }
  }, [cwd, sessionId]);

  useEffect(() => {
    void refresh();
  }, [refresh, gitVersion, fsVersion, artifactVersion]);

  const handleStage = async (paths: string[], unstage: boolean) => {
    if (!cwd || paths.length === 0) return;
    await invoke("git:stage", { cwd, paths, unstage }).catch(() => undefined);
    void refresh();
  };

  const handleDiscard = async (paths: string[]) => {
    if (!cwd || paths.length === 0) return;
    await invoke("git:discard", { cwd, paths }).catch(() => undefined);
    void refresh();
  };

  const handleAiCommitMsg = async () => {
    if (!cwd) return;
    setBusy(true);
    try {
      const res = await invoke<{ message?: string }>("git:generate-commit-msg", { cwd });
      if (res?.message) setCommitMsg(res.message);
    } finally {
      setBusy(false);
    }
  };

  const handleCommit = async () => {
    if (!cwd || !commitMsg.trim()) return;
    setBusy(true);
    try {
      await invoke("git:commit", { cwd, message: commitMsg.trim() });
      setCommitMsg("");
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreCheckpoint = async (checkpointId: string) => {
    if (!sessionId) return;
    setBusy(true);
    try {
      await invoke("checkpoint:restore", { sessionId, checkpointId });
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const handleCreateCheckpoint = async () => {
    if (!sessionId || !cwd) return;
    setBusy(true);
    try {
      await invoke("checkpoint:create", {
        sessionId,
        cwd,
        label: `Manual (${new Date().toLocaleTimeString()})`,
      });
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  if (!cwd) {
    return (
      <div className="app__right-sidebar-empty">
        Open a Git repository to stage files, switch branches, and restore checkpoints.
      </div>
    );
  }

  const entries = status?.entries ?? [];
  const staged = entries.filter((e) => e.x !== " " && e.x !== "?");
  const unstaged = entries.filter((e) => e.x === "?" || e.y !== " ");

  return (
    <div className="right-panel-section" data-testid="right-changes-panel">
      <div className="app__right-changes-bar">
        <DropdownMenu
          open={branchMenuOpen}
          onOpenChange={setBranchMenuOpen}
          onClose={() => setBranchMenuOpen(false)}
          preferredPosition="below"
          align="left"
          role="menu"
          ariaLabel="Switch Git branch"
          trigger={
            <button type="button" className="app__right-changes-branch-btn">
              <GitBranch size={13} strokeWidth={1.75} />
              <span>{status?.isRepo ? status.branch || "detached" : "No Git repo"}</span>
              <ChevronDown size={12} />
            </button>
          }
        >
          {branches.map((br) => (
            <button
              key={br}
              type="button"
              role="menuitem"
              className={
                "app-dropdown__item" +
                (br === status?.branch ? " app-dropdown__item--active" : "")
              }
              onClick={() => {
                setBranchMenuOpen(false);
                void invoke("git:checkout", { cwd, branch: br })
                  .then(() => refresh())
                  .catch(() => undefined);
              }}
            >
              <GitBranch size={12} />
              <span className="app-dropdown__item-label">{br}</span>
            </button>
          ))}
        </DropdownMenu>

        <button
          type="button"
          className="app__right-changes-refresh"
          onClick={() => void refresh()}
          aria-label="Refresh file changes"
          title="Refresh"
        >
          <RefreshCw size={13} strokeWidth={1.75} className={loading ? "spin" : ""} />
        </button>
      </div>

      {status?.isRepo && (
        <div className="right-git-commit-box">
          <input
            type="text"
            className="right-panel-input"
            placeholder="Commit message…"
            value={commitMsg}
            disabled={busy}
            onChange={(e) => setCommitMsg(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void handleCommit();
            }}
          />
          <div className="right-git-commit-actions">
            <button
              type="button"
              className="right-panel-btn"
              disabled={busy || entries.length === 0}
              onClick={() => void handleAiCommitMsg()}
              title="Draft commit message from current changes"
            >
              <Sparkles size={12} />
              <span>AI Message</span>
            </button>
            <button
              type="button"
              className="right-panel-btn right-panel-btn--primary"
              disabled={busy || !commitMsg.trim() || staged.length === 0}
              onClick={() => void handleCommit()}
            >
              Commit ({staged.length})
            </button>
          </div>
        </div>
      )}

      {entries.length === 0 && !loading ? (
        <div className="right-panel-muted">Working tree clean — no uncommitted changes.</div>
      ) : (
        <>
          {staged.length > 0 && (
            <div className="right-git-group">
              <div className="right-panel-section__head">
                <span>Staged ({staged.length})</span>
                <button
                  type="button"
                  className="right-panel-link"
                  onClick={() => void handleStage(staged.map((e) => e.path), true)}
                >
                  Unstage all
                </button>
              </div>
              <ul className="app__right-changes-list">
                {staged.map((entry) => (
                  <li key={`s-${entry.path}`} className="app__right-changes-item">
                    <span className="app__right-changes-badge">{entry.x}</span>
                    <button
                      type="button"
                      className="app__right-changes-path-btn"
                      onClick={() => void openDiff(entry.path, cwd, true)}
                      title={`View staged diff: ${entry.path}`}
                    >
                      {entry.path}
                    </button>
                    <button
                      type="button"
                      className="right-panel-icon-btn"
                      onClick={() => void handleStage([entry.path], true)}
                      title="Unstage"
                    >
                      <Minus size={12} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {unstaged.length > 0 && (
            <div className="right-git-group">
              <div className="right-panel-section__head">
                <span>Changes ({unstaged.length})</span>
                <button
                  type="button"
                  className="right-panel-link"
                  onClick={() => void handleStage(unstaged.map((e) => e.path), false)}
                >
                  Stage all
                </button>
              </div>
              <ul className="app__right-changes-list">
                {unstaged.map((entry) => (
                  <li key={`u-${entry.path}`} className="app__right-changes-item">
                    <span className="app__right-changes-badge">
                      {entry.x === "?" ? "U" : entry.y}
                    </span>
                    <button
                      type="button"
                      className="app__right-changes-path-btn"
                      onClick={() => void openDiff(entry.path, cwd, false)}
                      title={`View diff: ${entry.path}`}
                    >
                      {entry.path}
                    </button>
                    <button
                      type="button"
                      className="right-panel-icon-btn"
                      onClick={() => void handleStage([entry.path], false)}
                      title="Stage file"
                    >
                      <Plus size={12} />
                    </button>
                    <button
                      type="button"
                      className="right-panel-icon-btn"
                      onClick={() => void handleDiscard([entry.path])}
                      title="Discard changes"
                    >
                      <RotateCcw size={11} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      {sessionId && (
        <>
          <div className="right-panel-divider" />
          <div className="right-panel-section__head">
            <span>Turn Checkpoints ({checkpoints.length})</span>
            <button
              type="button"
              className="right-panel-link"
              disabled={busy}
              onClick={() => void handleCreateCheckpoint()}
            >
              + Save Snapshot
            </button>
          </div>
          {checkpoints.length === 0 ? (
            <div className="right-panel-muted">
              Automatic workspace snapshots appear here before each AI edit turn.
            </div>
          ) : (
            <ul className="right-checkpoints-list">
              {checkpoints.slice(0, 8).map((cp) => (
                <li key={cp.id} className="right-checkpoint-item">
                  <div className="right-checkpoint-item__meta">
                    <History size={12} />
                    <span className="right-checkpoint-item__label" title={cp.label}>
                      {cp.label}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="right-panel-link"
                    disabled={busy}
                    onClick={() => void handleRestoreCheckpoint(cp.id)}
                  >
                    Restore
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
