/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useState } from "react";
import {
  ArrowUp,
  ChevronDown,
  GitBranch,
  History,
  Minus,
  Plus,
  RotateCcw,
} from "lucide-react";
import { DropdownMenu, SkeletonShapeBlock, WorkbenchWatermark } from "@app/primitives";
import { invoke } from "@app/platform/electronApi";
import { useSessionsStore } from "@/stores/sessionsStore";
import { useWorkspaceTabsStore } from "@app/editor/workspaceTabsController";
import { useLiveStatusStore } from "@app/state/liveStatusStore";
import { useSessionStore } from "@app/state/sessionStore";
import type { GitStatusView, RightToolMenuItem } from "./rightSidebarController";

interface CheckpointMeta {
  id: string;
  label: string;
  createdAt: string;
  fileCount: number;
}

export function RightChangesPanel({
  cwd,
  onMenuItemsChange,
}: {
  cwd?: string;
  onMenuItemsChange?: (items: readonly RightToolMenuItem[]) => void;
}) {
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

  const handleStage = useCallback(async (paths: string[], unstage: boolean) => {
    if (!cwd || paths.length === 0) return;
    await invoke("git:stage", { cwd, paths, unstage }).catch(() => undefined);
    void refresh();
  }, [cwd, refresh]);

  const handleDiscard = useCallback(async (paths: string[]) => {
    if (!cwd || paths.length === 0) return;
    await invoke("git:discard", { cwd, paths }).catch(() => undefined);
    void refresh();
  }, [cwd, refresh]);

  const handleAiCommitMsg = useCallback(async () => {
    if (!cwd) return;
    setBusy(true);
    try {
      const res = await invoke<{ message?: string }>("git:generate-commit-msg", { cwd });
      if (res?.message) setCommitMsg(res.message);
    } finally {
      setBusy(false);
    }
  }, [cwd]);

  const handleCommit = useCallback(async () => {
    if (!cwd || !commitMsg.trim()) return;
    setBusy(true);
    try {
      await invoke("git:commit", { cwd, message: commitMsg.trim() });
      setCommitMsg("");
      await refresh();
    } finally {
      setBusy(false);
    }
  }, [commitMsg, cwd, refresh]);

  const handleRestoreCheckpoint = useCallback(async (checkpointId: string) => {
    if (!sessionId) return;
    setBusy(true);
    try {
      await invoke("checkpoint:restore", { sessionId, checkpointId });
      await refresh();
    } finally {
      setBusy(false);
    }
  }, [refresh, sessionId]);

  const handleCreateCheckpoint = useCallback(async () => {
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
  }, [cwd, refresh, sessionId]);

  const entries = status?.entries ?? [];
  const staged = entries.filter((e) => e.x !== " " && e.x !== "?");
  const unstaged = entries.filter((e) => e.x === "?" || e.y !== " ");

  useEffect(() => {
    if (!onMenuItemsChange) return;
    const items: RightToolMenuItem[] = [
      {
        id: "refresh-changes",
        label: loading ? "Refreshing…" : "Refresh changes",
        disabled: !cwd || loading,
        onSelect: () => void refresh(),
      },
    ];
    if (status?.isRepo) {
      items.push(
        {
          id: "stage-all",
          label: "Stage all changes",
          separatorBefore: true,
          disabled: busy || unstaged.length === 0,
          onSelect: () => void handleStage(unstaged.map((e) => e.path), false),
        },
        {
          id: "unstage-all",
          label: "Unstage all changes",
          disabled: busy || staged.length === 0,
          onSelect: () => void handleStage(staged.map((e) => e.path), true),
        },
        {
          id: "ai-commit-msg",
          label: "Draft AI commit message",
          separatorBefore: true,
          disabled: busy || entries.length === 0,
          onSelect: () => void handleAiCommitMsg(),
        },
      );
    }
    if (sessionId && cwd) {
      items.push({
        id: "save-snapshot",
        label: "Save checkpoint snapshot",
        separatorBefore: true,
        disabled: busy,
        onSelect: () => void handleCreateCheckpoint(),
      });
    }
    onMenuItemsChange(items);
  }, [
    busy,
    cwd,
    entries.length,
    handleAiCommitMsg,
    handleCreateCheckpoint,
    handleStage,
    loading,
    onMenuItemsChange,
    refresh,
    sessionId,
    staged,
    status?.isRepo,
    unstaged,
  ]);

  if (!cwd) {
    return (
      <WorkbenchWatermark
        surface="sidebar"
        compact
        subtitle="Open a Git repository to stage files, switch branches, and restore checkpoints."
      />
    );
  }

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
      </div>

      {status?.isRepo && (
        <div className="right-task-input-row">
          <input
            type="text"
            className="right-panel-input right-panel-input--pill"
            placeholder="Commit message…"
            value={commitMsg}
            disabled={busy}
            onChange={(e) => setCommitMsg(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void handleCommit();
            }}
          />
          <button
            type="button"
            className="right-panel-circle-btn"
            disabled={busy || !commitMsg.trim() || staged.length === 0}
            onClick={() => void handleCommit()}
            aria-label={`Commit ${staged.length} staged files`}
            title={`Commit (${staged.length})`}
          >
            <ArrowUp size={13} strokeWidth={2.1} aria-hidden="true" />
          </button>
        </div>
      )}

      {loading && entries.length === 0 ? (
        <SkeletonShapeBlock shape="entry-list" count={4} />
      ) : entries.length === 0 ? (
        <div className="right-panel-muted">Working tree clean — no uncommitted changes.</div>
      ) : (
        <>
          {staged.length > 0 && (
            <div className="right-git-group">
              <div className="right-panel-section__head">
                <span>Staged ({staged.length})</span>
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
