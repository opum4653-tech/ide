/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useState } from "react";
import { FolderOpen, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@app/ui-primitives";
import { invoke } from "@app/platform/electron-api";
import {
  worktreesList,
  worktreesPrune,
  worktreesRemove,
  type AgentRuntimeConfig,
  type AgentRuntimeConfigPatch,
  type ManagedWorktreesSummary,
} from "@app/ui-contract/pi-client";
import { setToast } from "@app/ui-state/toast-store";

interface AgentsWorktreesCardProps {
  config: AgentRuntimeConfig;
  onUpdateConfig: (patch: AgentRuntimeConfigPatch) => void;
}

function formatMb(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  if (mb < 1) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${mb.toFixed(1)} MB`;
}

export function AgentsWorktreesCard({ config, onUpdateConfig }: AgentsWorktreesCardProps) {
  const [summary, setSummary] = useState<ManagedWorktreesSummary | null>(null);
  const [busy, setBusy] = useState(false);

  const loadWorktrees = useCallback(async () => {
    setBusy(true);
    try {
      const next = await worktreesList();
      setSummary(next);
    } catch {
      setSummary(null);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void loadWorktrees();
  }, [loadWorktrees]);

  const handlePrune = async () => {
    setBusy(true);
    try {
      const res = await worktreesPrune(undefined, {
        maxWorktrees: config.maxWorktrees,
        maxWorktreeSizeGb: config.maxWorktreeSizeGb,
      });
      setSummary(res.summary);
      setToast(
        res.prunedPaths.length > 0
          ? `Pruned ${res.prunedPaths.length} worktree(s).`
          : "No excess clean worktrees needed pruning.",
      );
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Failed to prune worktrees");
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (path: string) => {
    setBusy(true);
    try {
      const res = await worktreesRemove(path, { cwd: summary?.cwd });
      if (!res.removed) {
        setToast(res.error || "Could not remove dirty worktree (commit or discard changes first).");
      } else {
        await loadWorktrees();
      }
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Failed to remove worktree");
    } finally {
      setBusy(false);
    }
  };

  const managedEntries = summary?.entries.filter((entry) => !entry.isMain) ?? [];

  return (
    <>
      <h3 className="settings-group-heading">Worktree Cleanup</h3>
      <p className="settings-section__desc">
        App periodically removes old clean worktrees to free disk space. Tune how aggressively cleanup runs.
      </p>
      <div className="settings-group">
        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Max Worktrees</div>
            <div className="settings-group__desc">
              Maximum number of App-managed worktrees to retain across workspaces. Older worktrees are removed first.
            </div>
          </div>
          <div className="settings-group__control">
            <div className="settings-stepper">
              <button
                type="button"
                className="settings-stepper__btn"
                aria-label="Decrease Max Worktrees"
                disabled={config.maxWorktrees <= 1}
                onClick={() => onUpdateConfig({ maxWorktrees: Math.max(1, config.maxWorktrees - 1) })}
              >
                -
              </button>
              <span className="settings-stepper__val" data-testid="max-worktrees-val">{config.maxWorktrees}</span>
              <button
                type="button"
                className="settings-stepper__btn"
                aria-label="Increase Max Worktrees"
                onClick={() => onUpdateConfig({ maxWorktrees: Math.min(200, config.maxWorktrees + 1) })}
              >
                +
              </button>
            </div>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Max Total Size (GB)</div>
            <div className="settings-group__desc">
              Maximum total size in GB across all managed worktrees. Set to 0 to disable the size limit.
            </div>
          </div>
          <div className="settings-group__control">
            <div className="settings-stepper">
              <button
                type="button"
                className="settings-stepper__btn"
                aria-label="Decrease Max Worktree Size"
                disabled={config.maxWorktreeSizeGb <= 0}
                onClick={() => onUpdateConfig({ maxWorktreeSizeGb: Math.max(0, config.maxWorktreeSizeGb - 5) })}
              >
                -
              </button>
              <span className="settings-stepper__val" data-testid="max-worktree-size-val">{config.maxWorktreeSizeGb}</span>
              <button
                type="button"
                className="settings-stepper__btn"
                aria-label="Increase Max Worktree Size"
                onClick={() => onUpdateConfig({ maxWorktreeSizeGb: Math.min(1000, config.maxWorktreeSizeGb + 5) })}
              >
                +
              </button>
            </div>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Auto-Prune Completed Swarm Worktrees</div>
            <div className="settings-group__desc">
              Automatically enforce count and GB limits whenever parallel worktree jobs complete
            </div>
          </div>
          <div className="settings-group__control">
            <button
              type="button"
              role="switch"
              aria-checked={config.autoPruneWorktrees}
              aria-label="Auto-Prune Completed Swarm Worktrees"
              className={"settings-switch" + (config.autoPruneWorktrees ? " settings-switch--on" : "")}
              onClick={() => onUpdateConfig({ autoPruneWorktrees: !config.autoPruneWorktrees })}
            >
              <span className="settings-switch__thumb" />
            </button>
          </div>
        </div>
      </div>

      <h3 className="settings-group-heading">App-Managed Worktrees</h3>
      <div className="settings-group">
        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">
              {managedEntries.length} active worktree(s)
              {summary ? ` · ${formatMb(summary.totalSizeBytes)}` : ""}
            </div>
            <div className="settings-group__desc">
              {summary?.cwd ? `Workspace: ${summary.cwd}` : "No git worktrees detected for current workspace"}
            </div>
          </div>
          <div className="settings-group__control settings-group__control--inline">
            <Button size="sm" variant="secondary" leadingIcon={<RefreshCw size={11} />} disabled={busy} onClick={() => void loadWorktrees()}>
              Refresh
            </Button>
            <Button size="sm" variant="secondary" disabled={busy || managedEntries.length === 0} onClick={() => void handlePrune()}>
              Prune Oldest
            </Button>
          </div>
        </div>

        {managedEntries.map((wt) => (
          <div key={wt.path} className="settings-group__row">
            <div className="settings-group__info">
              <div className="settings-group__title">
                {wt.branch} ({formatMb(wt.sizeBytes)})
              </div>
              <div className="settings-group__desc">
                {wt.path} · {wt.dirty ? "Uncommitted changes" : "Clean"}
              </div>
            </div>
            <div className="settings-group__control settings-group__control--inline">
              <button
                type="button"
                className="settings-icon-btn"
                title="Open worktree folder"
                onClick={() => void invoke("shellfs:open-path", { path: wt.path })}
              >
                <FolderOpen size={12} />
              </button>
              <button
                type="button"
                className="settings-icon-btn"
                title="Remove worktree"
                disabled={busy}
                onClick={() => void handleRemove(wt.path)}
              >
                <Trash2 size={12} />
              </button>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
