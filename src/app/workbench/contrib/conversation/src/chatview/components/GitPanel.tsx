/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useRef, useState } from "react";

import { invoke } from "@app/platform/electron-api";
import { useLocale } from "@app/ui-locale/client";
import { Skeleton } from "@app/ui-primitives";
import type { GitStatusEntry, GitStatusState } from "../controller/useGitStatus";

export interface GitLogEntry {
  hash: string;
  shortHash: string;
  subject: string;
  author: string;
  date: string;
}

export interface GitSectionProps {
  cwd?: string;
   
  selectedPath?: string;
  onSelect: (path: string) => void;
  onToast?: (msg: string) => void;
   
  status: GitStatusState | null;
  loading: boolean;
  error: string | null;
  onReload: () => void | Promise<void>;
}

function basename(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

function statusCode(entry: GitStatusEntry): string {
  return `${entry.x}${entry.y}`.replace(/\s/g, "");
}

function isStaged(entry: GitStatusEntry): boolean {
  return entry.x !== " " && entry.x !== "?";
}

function isUntracked(entry: GitStatusEntry): boolean {
  return entry.x === "?" && entry.y === "?";
}

function isUnstaged(entry: GitStatusEntry): boolean {
  return !isUntracked(entry) && entry.y !== " ";
}

export function GitSection({
  cwd,
  selectedPath,
  onSelect,
  onToast,
  status,
  loading,
  error,
  onReload,
}: GitSectionProps) {
  const locale = useLocale();
   
  const translateRef = useRef(locale.t);
  translateRef.current = locale.t;
  const t = useCallback(
    (key: string, params?: Record<string, unknown>) => translateRef.current(key, params),
    [],
  );

  const [message, setMessage] = useState("");
  const [committing, setCommitting] = useState(false);
  const [busyPath, setBusyPath] = useState<string | null>(null);
  const [commits, setCommits] = useState<GitLogEntry[] | null>(null);
  const [expandedCommit, setExpandedCommit] = useState<string | null>(null);
  const [commitPatch, setCommitPatch] = useState<Record<string, string>>({});
  const [loadingCommit, setLoadingCommit] = useState<string | null>(null);

  const entries = status?.entries ?? [];
  const staged = entries.filter(isStaged);
  const unstaged = entries.filter(isUnstaged);
  const untracked = entries.filter(isUntracked);

  const loadLog = useCallback(async () => {
    if (!cwd) return;
    try {
      const result = (await invoke("git:log", { cwd, limit: 20 })) as { commits: GitLogEntry[] };
      setCommits(result.commits ?? []);
    } catch (e) {
      setCommits([]);
      onToast?.(t("git.logFailed", { error: String(e).replace(/^Error:\s*/, "") }));
    }
  }, [cwd, onToast, t]);

  const handleStage = useCallback(
    async (entry: GitStatusEntry, unstage: boolean) => {
      if (!cwd) return;
      setBusyPath(entry.path);
      try {
        await invoke("git:stage", { cwd, paths: [entry.path], unstage });
        await onReload();
      } catch (e) {
        onToast?.(t("git.stageFailed", { error: String(e).replace(/^Error:\s*/, "") }));
      } finally {
        setBusyPath(null);
      }
    },
    [cwd, onToast, onReload, t],
  );

  const handleCommit = useCallback(async () => {
    if (!cwd) return;
    const trimmed = message.trim();
    if (!trimmed) {
      onToast?.(t("git.commitEmpty"));
      return;
    }
    if (staged.length === 0) {
      onToast?.(t("git.commitNoStaged"));
      return;
    }
    setCommitting(true);
    try {
      const result = (await invoke("git:commit", { cwd, message: trimmed })) as { hash: string };
      setMessage("");
      await onReload();
      await loadLog();
      onToast?.(t("git.commitOk", { hash: result.hash ?? "" }));
    } catch (e) {
      onToast?.(t("git.commitFailed", { error: String(e).replace(/^Error:\s*/, "") }));
    } finally {
      setCommitting(false);
    }
  }, [cwd, loadLog, message, onReload, onToast, staged.length, t]);

  if (!cwd) return null;
  if (error) {
    return <p className="tool-side-panel__empty">{t("git.loadFailed", { error })}</p>;
  }
  if (status && !status.isRepo) {
    return <p className="tool-side-panel__empty">{t("git.notRepo")}</p>;
  }

  const renderRow = (entry: GitStatusEntry, stagedSide: boolean) => (
    <li key={`${entry.x}${entry.y}:${entry.path}`} className="artifacts-list__item">
      <button
        type="button"
        className={
          "artifacts-list__main" +
          (entry.path === selectedPath ? " artifacts-list__main--active" : "")
        }
        onClick={() => onSelect(entry.path)}
        title={entry.path}
      >
        <span className="artifacts-list__name">{basename(entry.path)}</span>
        <span className="artifacts-list__path">{entry.path}</span>
        <span className="artifacts-list__meta">
          {statusCode(entry)}
          {entry.origPath ? ` · ${basename(entry.origPath)}` : ""}
        </span>
      </button>
      <button
        type="button"
        className="artifacts-list__open"
        disabled={busyPath === entry.path}
        onClick={() => void handleStage(entry, stagedSide)}
        title={stagedSide ? t("git.unstage") : t("git.stage")}
      >
        {stagedSide ? t("git.unstageShort") : t("git.stageShort")}
      </button>
    </li>
  );

  return (
    <div className="git-panel">
      <div className="git-panel__commit">
        <textarea
          className="git-panel__message"
          value={message}
          rows={2}
          placeholder={t("git.commitPlaceholder")}
          onChange={(e) => setMessage(e.target.value)}
        />
        <div className="git-panel__commit-row">
          <span className="git-panel__branch" title={t("git.branch")}>
            {status?.branch || "—"}
          </span>
          <button
            type="button"
            className="git-panel__commit-btn"
            disabled={committing || staged.length === 0}
            onClick={() => void handleCommit()}
          >
            {committing ? t("git.committing") : t("git.commit")}
          </button>
        </div>
      </div>

      {loading && entries.length === 0 ? (
        <div className="tool-side-panel__empty" role="status" aria-busy="true" aria-label={t("git.loading")}>
          <Skeleton count={4} height={22} />
        </div>
      ) : (
        <>
          <section className="git-panel__group" aria-label={t("git.staged")}>
            <header className="git-panel__group-head">
              <span>{t("git.staged")}</span>
              <span className="git-panel__count">{staged.length}</span>
            </header>
            {staged.length === 0 ? (
              <p className="git-panel__empty">{t("git.noStaged")}</p>
            ) : (
              <ul className="artifacts-list">{staged.map((e) => renderRow(e, true))}</ul>
            )}
          </section>

          <section className="git-panel__group" aria-label={t("git.unstaged")}>
            <header className="git-panel__group-head">
              <span>{t("git.unstaged")}</span>
              <span className="git-panel__count">{unstaged.length}</span>
            </header>
            {unstaged.length === 0 ? (
              <p className="git-panel__empty">{t("git.noUnstaged")}</p>
            ) : (
              <ul className="artifacts-list">{unstaged.map((e) => renderRow(e, false))}</ul>
            )}
          </section>

          {untracked.length > 0 && (
            <section className="git-panel__group" aria-label={t("git.untracked")}>
              <header className="git-panel__group-head">
                <span>{t("git.untracked")}</span>
                <span className="git-panel__count">{untracked.length}</span>
              </header>
              <ul className="artifacts-list">{untracked.map((e) => renderRow(e, false))}</ul>
            </section>
          )}

          <section className="git-panel__group" aria-label={t("git.recentCommits")}>
            <header className="git-panel__group-head">
              <button
                type="button"
                className="git-panel__group-toggle"
                onClick={() => {
                  if (commits) {
                    setCommits(null);
                    return;
                  }
                  void loadLog();
                }}
              >
                {t("git.recentCommits")}
              </button>
            </header>
            {commits && commits.length === 0 ? (
              <p className="git-panel__empty">{t("git.noCommits")}</p>
            ) : (
              commits &&
              commits.map((c) => {
                const isExpanded = expandedCommit === c.hash;
                return (
                  <div key={c.hash} className="git-panel__commit-item">
                    <button
                      type="button"
                      className="git-panel__commit-row-item"
                      title={`${c.hash} ${c.subject}`}
                      aria-expanded={isExpanded}
                      onClick={() => {
                        if (isExpanded) {
                          setExpandedCommit(null);
                          return;
                        }
                        setExpandedCommit(c.hash);
                        if (!commitPatch[c.hash] && cwd) {
                          setLoadingCommit(c.hash);
                          void invoke<{ patch?: string }>("git:diff", { cwd, commitHash: c.hash })
                            .then((res) => {
                              setCommitPatch((prev) => ({ ...prev, [c.hash]: res?.patch || "(empty commit)" }));
                            })
                            .catch((err) => {
                              onToast?.(String(err).replace(/^Error:\s*/, ""));
                            })
                            .finally(() => setLoadingCommit(null));
                        }
                      }}
                    >
                      <span className="git-panel__commit-hash">{c.shortHash}</span>
                      <span className="git-panel__commit-subject">{c.subject}</span>
                    </button>
                    {isExpanded && (
                      <pre className="git-panel__commit-patch" data-testid={`git-commit-patch-${c.shortHash}`}>
                        {loadingCommit === c.hash ? "Loading commit diff…" : commitPatch[c.hash] ?? ""}
                      </pre>
                    )}
                  </div>
                );
              })
            )}
          </section>

          <button
            type="button"
            className="git-panel__refresh"
            onClick={() => {
              void onReload();
              void loadLog();
            }}
          >
            {t("git.refresh")}
          </button>
        </>
      )}
    </div>
  );
}

export interface GitDiffViewProps {
  path: string;
  cwd?: string;
  onToast?: (msg: string) => void;
}

export function GitDiffView({ path, cwd, onToast }: GitDiffViewProps) {
  const locale = useLocale();
  const translateRef = useRef(locale.t);
  translateRef.current = locale.t;
  const t = useCallback(
    (key: string, params?: Record<string, unknown>) => translateRef.current(key, params),
    [],
  );

  const [patch, setPatch] = useState<string | null>(null);
  const [scope, setScope] = useState<"unstaged" | "staged" | "none">("none");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!cwd) return;
    void (async () => {
      try {
        const unstaged = (await invoke("git:diff", { cwd, path, staged: false })) as {
          patch: string;
        };
        if (cancelled) return;
        if (unstaged.patch && unstaged.patch.trim()) {
          setPatch(unstaged.patch);
          setScope("unstaged");
          setError(null);
          return;
        }
        const staged = (await invoke("git:diff", { cwd, path, staged: true })) as {
          patch: string;
        };
        if (cancelled) return;
        if (staged.patch && staged.patch.trim()) {
          setPatch(staged.patch);
          setScope("staged");
        } else {
          setPatch("");
          setScope("none");
        }
        setError(null);
      } catch (e) {
        if (cancelled) return;
        setError(String(e).replace(/^Error:\s*/, ""));
        setPatch(null);
        onToast?.(t("git.diffFailed", { error: String(e).replace(/^Error:\s*/, "") }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [cwd, path, onToast, t]);

  if (error) {
    return <p className="tool-side-panel__empty">{t("git.diffFailed", { error })}</p>;
  }
  if (patch === null) {
    return (
      <div className="tool-side-panel__empty" role="status" aria-busy="true" aria-label={t("git.loading")}>
        <Skeleton count={5} height={22} />
      </div>
    );
  }
  const label = scope === "staged" ? t("git.staged") : t("git.unstaged");
  return (
    <div className="git-diff">
      <div className="git-diff__bar">
        <span className="git-diff__path" title={path}>
          {path}
        </span>
        {scope !== "none" && <span className="git-diff__scope">{label}</span>}
      </div>
      <pre className="git-diff__patch">{patch || t("git.noDiff")}</pre>
    </div>
  );
}
