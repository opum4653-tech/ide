/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, GitBranch, Plus, Search } from "lucide-react";
import { DropdownMenu, DropdownMenuDivider } from "@app/ui-primitives";
import { invoke } from "@app/platform/electron-api";

interface GitStatusSnapshot {
  isRepo: boolean;
  branch: string;
}

interface GitBranchesResult {
  current: string;
  branches: string[];
}

export function BranchPicker({
  cwd,
  preferredPosition = "below",
  onBranchChanged,
  onToast,
}: {
  cwd?: string;
  preferredPosition?: "above" | "below";
  onBranchChanged?: (branch: string) => void;
  onToast?: (msg: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [isRepo, setIsRepo] = useState(false);
  const [currentBranch, setCurrentBranch] = useState("");
  const [branches, setBranches] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);

  const loadStatus = useCallback(async () => {
    if (!cwd?.trim()) {
      setIsRepo(false);
      setCurrentBranch("");
      setBranches([]);
      return;
    }
    try {
      const st = await invoke<GitStatusSnapshot>("git:status", { cwd });
      if (!st?.isRepo || !st.branch) {
        setIsRepo(false);
        setCurrentBranch("");
        return;
      }
      setIsRepo(true);
      setCurrentBranch(st.branch);
    } catch {
      setIsRepo(false);
      setCurrentBranch("");
    }
  }, [cwd]);

  const loadBranches = useCallback(async () => {
    if (!cwd?.trim()) return;
    try {
      const res = await invoke<GitBranchesResult>("git:branches", { cwd });
      if (res) {
        setBranches(res.branches);
        if (res.current) setCurrentBranch(res.current);
      }
    } catch {
      // ignore non-git or untrusted error
    }
  }, [cwd]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (open) {
      setQuery("");
      void loadBranches();
    }
  }, [open, loadBranches]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return branches;
    return branches.filter((b) => b.toLowerCase().includes(q));
  }, [branches, query]);

  const canCreateNew = useMemo(() => {
    const q = query.trim();
    if (!q || /[\s~^:?*[\]\\]/.test(q) || q.startsWith("-")) return false;
    return !branches.some((b) => b.toLowerCase() === q.toLowerCase());
  }, [branches, query]);

  const checkoutBranch = async (branch: string, create = false) => {
    if (!cwd || busy) return;
    setBusy(true);
    try {
      const res = await invoke<{ branch: string }>("git:checkout", { cwd, branch, create });
      const next = res?.branch || branch;
      setCurrentBranch(next);
      setOpen(false);
      onBranchChanged?.(next);
      onToast?.(create ? `Created and switched to ${next}` : `Switched branch to ${next}`);
    } catch (error) {
      onToast?.(error instanceof Error ? error.message.replace(/^Error:\s*/, "") : String(error));
    } finally {
      setBusy(false);
    }
  };

  if (!isRepo || !currentBranch) return null;

  return (
    <div className="wb-composer-meta__control">
      <DropdownMenu
        open={open}
        onOpenChange={setOpen}
        onClose={() => setOpen(false)}
        trigger={
          <button
            type="button"
            className="wb-composer-meta__btn"
            aria-label={`Git branch ${currentBranch}`}
            title={`Branch: ${currentBranch}`}
          >
            <GitBranch size={13} strokeWidth={1.75} className="wb-composer-meta__icon" aria-hidden="true" />
            <span className="wb-composer-meta__label">{currentBranch}</span>
            <ChevronDown size={12} strokeWidth={1.75} className="wb-composer-meta__arrow" aria-hidden="true" />
          </button>
        }
        className="wb-composer-meta__menu"
        preferredPosition={preferredPosition}
        align="left"
        role="listbox"
        ariaLabel="Git branches"
        repositionDeps={[branches.length, query]}
      >
        <div className="app-dropdown__search">
          <Search size={13} strokeWidth={1.75} aria-hidden="true" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search or create branch..."
            aria-label="Search branches"
            autoFocus
            onKeyDown={(e) => e.stopPropagation()}
          />
        </div>
        {canCreateNew && (
          <>
            <button
              type="button"
              className="app-dropdown__item"
              disabled={busy}
              onClick={() => void checkoutBranch(query.trim(), true)}
            >
              <span className="app-dropdown__item-icon" aria-hidden="true">
                <Plus size={14} strokeWidth={1.75} />
              </span>
              <span className="app-dropdown__item-label">Create branch "{query.trim()}"</span>
            </button>
            <DropdownMenuDivider />
          </>
        )}
        {filtered.length === 0 ? (
          <div className="app-dropdown__empty">No matching branches</div>
        ) : (
          filtered.map((branch) => {
            const active = branch === currentBranch;
            return (
              <button
                key={branch}
                type="button"
                role="option"
                aria-selected={active}
                disabled={busy}
                className={"app-dropdown__item" + (active ? " app-dropdown__item--active" : "")}
                onClick={() => void checkoutBranch(branch, false)}
              >
                <span className="app-dropdown__item-icon" aria-hidden="true">
                  <GitBranch size={13} strokeWidth={1.75} />
                </span>
                <span className="app-dropdown__item-label">{branch}</span>
                {active && (
                  <span className="app-dropdown__item-check" aria-hidden="true">
                    <Check size={13} strokeWidth={2} />
                  </span>
                )}
              </button>
            );
          })
        )}
      </DropdownMenu>
    </div>
  );
}
