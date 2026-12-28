/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  GitFork,
  Laptop,
  Monitor,
  Plus,
  Search,
  Terminal,
} from "lucide-react";
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuPortal,
  MenuSeparator,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  MenuTrigger,
} from "@app/primitives";
import { PromptDialog } from "@app/dialogs";
import { parseSshTarget } from "@app/platform/security/commandRisk";
import { invoke } from "@app/platform/electronApi";
import { useSessionStore } from "@app/state/sessionStore";
import {
  ninsorAgentGetExecutionTarget,
  ninsorAgentSetExecutionTarget,
  type SessionExecutionTarget,
} from "@app/contract/ninsorAgentClient";

interface GitWorktreeEntry {
  path: string;
  head: string;
  branch: string;
  isMain: boolean;
}

interface SshConfiguredHost {
  alias: string;
  hostName?: string;
  user?: string;
  port: number;
}

interface ConnectSshResponse {
  ok: boolean;
  target: string;
  port: number;
  remotePath?: string;
  error?: string;
  needsInteractiveAuth?: boolean;
  launchedTerminal?: boolean;
}

function normalizePathKey(value: string): string {
  return value.replace(/[\\/]+$/, "").toLowerCase();
}

export function ExecutionTargetPicker({
  cwd,
  preferredPosition = "below",
  onSelectWorkspace,
  onToast,
}: {
  cwd?: string;
  preferredPosition?: "above" | "below";
  onSelectWorkspace?: (cwd: string) => void;
  onToast?: (msg: string) => void;
}) {
  const sessionId = useSessionStore((s) => s.sessionId);
  const [open, setOpen] = useState(false);
  const [sshQuery, setSshQuery] = useState("");
  const [sshHosts, setSshHosts] = useState<SshConfiguredHost[]>([]);
  const [worktrees, setWorktrees] = useState<GitWorktreeEntry[]>([]);
  const [sessionTarget, setSessionTarget] = useState<SessionExecutionTarget>({ kind: "local" });
  const [sshDialogOpen, setSshDialogOpen] = useState(false);
  const [worktreeDialogOpen, setWorktreeDialogOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const activeRemoteTarget =
    sessionTarget.kind === "ssh"
      ? sessionTarget.label || (sessionTarget.user ? `${sessionTarget.user}@${sessionTarget.host}` : sessionTarget.host)
      : null;

  useEffect(() => {
    let cancelled = false;
    void ninsorAgentGetExecutionTarget(sessionId).then((target) => {
      if (!cancelled) setSessionTarget(target);
    });
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  const loadWorktrees = useCallback(async () => {
    if (!cwd?.trim()) {
      setWorktrees([]);
      return;
    }
    try {
      const res = await invoke<{ worktrees?: GitWorktreeEntry[] }>("git:worktrees", { cwd });
      setWorktrees(Array.isArray(res?.worktrees) ? res.worktrees : []);
    } catch {
      setWorktrees([]);
    }
  }, [cwd]);

  const loadSshHosts = useCallback(async () => {
    try {
      const res = await invoke<{ hosts?: SshConfiguredHost[] }>("startup:list-ssh-hosts");
      setSshHosts(Array.isArray(res?.hosts) ? res.hosts : []);
    } catch {
      setSshHosts([]);
    }
  }, []);

  useEffect(() => {
    void loadWorktrees();
    const onBranchChanged = () => void loadWorktrees();
    window.addEventListener("app:branch-changed", onBranchChanged);
    return () => window.removeEventListener("app:branch-changed", onBranchChanged);
  }, [loadWorktrees]);

  useEffect(() => {
    if (!open) {
      setSshQuery("");
      return;
    }
    void loadWorktrees();
    void loadSshHosts();
  }, [open, loadWorktrees, loadSshHosts]);

  const mainWorktree = useMemo(() => worktrees.find((wt) => wt.isMain), [worktrees]);
  const activeWorktree = useMemo(() => {
    if (!cwd) return undefined;
    const key = normalizePathKey(cwd);
    return worktrees.find((wt) => normalizePathKey(wt.path) === key);
  }, [cwd, worktrees]);
  const secondaryWorktrees = useMemo(() => worktrees.filter((wt) => !wt.isMain), [worktrees]);

  const isWorktreeActive = Boolean(activeWorktree && !activeWorktree.isMain);
  const isLocalMainActive = !isWorktreeActive && !activeRemoteTarget;

  const filteredSshHosts = useMemo(() => {
    const q = sshQuery.trim().toLowerCase();
    if (!q) return sshHosts;
    return sshHosts.filter(
      (h) =>
        h.alias.toLowerCase().includes(q) ||
        (h.hostName?.toLowerCase().includes(q) ?? false) ||
        (h.user?.toLowerCase().includes(q) ?? false),
    );
  }, [sshHosts, sshQuery]);

  const handleSelectLocal = async () => {
    const next = await ninsorAgentSetExecutionTarget({ kind: "local" }, sessionId).catch(() => ({ kind: "local" as const }));
    setSessionTarget(next);
    if (isWorktreeActive && mainWorktree && onSelectWorkspace) {
      onSelectWorkspace(mainWorktree.path);
    }
    setOpen(false);
  };

  const handleConnectSshHost = async (target: { host: string; user?: string; port: number; label?: string }) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await invoke<ConnectSshResponse>("startup:connect-ssh", {
        host: target.host,
        ...(target.user ? { user: target.user } : {}),
        port: target.port,
        ...(target.label ? { label: target.label } : {}),
        ...(sessionId && !sessionId.startsWith("__pending_") ? { sessionId, bindSession: true } : {}),
        openTerminal: false,
      });
      if (!res?.ok) {
        if (res?.needsInteractiveAuth) {
          onToast?.(
            `SSH key/agent auth required for ${res.target}. Opening interactive SSH terminal to complete setup...`,
          );
          void invoke("startup:connect-ssh", {
            host: target.host,
            ...(target.user ? { user: target.user } : {}),
            port: target.port,
            openTerminal: true,
          }).catch(() => undefined);
          return;
        }
        onToast?.(res?.error || "SSH connection failed");
        return;
      }
      const nextTarget: SessionExecutionTarget = {
        kind: "ssh",
        host: target.host,
        ...(target.user ? { user: target.user } : {}),
        port: target.port,
        remotePath: res.remotePath || ".",
        ...(target.label ? { label: target.label } : {}),
      };
      const persisted = await ninsorAgentSetExecutionTarget(nextTarget, sessionId).catch(() => nextTarget);
      setSessionTarget(persisted);
      setOpen(false);
      setSshDialogOpen(false);
      onToast?.(`Agent connected via SSH to ${res.target} (${res.remotePath || "~"})`);
    } catch (error) {
      onToast?.(error instanceof Error ? error.message.replace(/^Error:\s*/, "") : String(error));
    } finally {
      setBusy(false);
    }
  };

  const handleCreateWorktree = async (rawName: string) => {
    if (!cwd || busy) return;
    const clean = rawName.trim();
    if (!clean) return;
    setBusy(true);
    try {
      const created = await invoke<{ path: string; branch: string }>("git:worktree-add", {
        cwd,
        name: clean,
      });
      const nextWt: SessionExecutionTarget = created?.path
        ? { kind: "worktree", path: created.path, ...(created.branch ? { branch: created.branch } : {}) }
        : { kind: "local" };
      const persisted = await ninsorAgentSetExecutionTarget(nextWt, sessionId).catch(() => nextWt);
      setSessionTarget(persisted);
      setWorktreeDialogOpen(false);
      setOpen(false);
      await loadWorktrees();
      if (created?.path && onSelectWorkspace) {
        onSelectWorkspace(created.path);
      }
      onToast?.(`Created worktree ${created?.branch || clean}`);
    } catch (error) {
      onToast?.(error instanceof Error ? error.message.replace(/^Error:\s*/, "") : String(error));
    } finally {
      setBusy(false);
    }
  };

  const triggerLabel = activeRemoteTarget
    ? activeRemoteTarget
    : isWorktreeActive && activeWorktree
      ? `Worktree · ${activeWorktree.branch}`
      : "This Computer";

  const TriggerIcon = activeRemoteTarget ? Monitor : isWorktreeActive ? GitFork : Laptop;

  return (
    <div className="wb-composer-meta__control">
      <Menu open={open} onOpenChange={setOpen}>
        <MenuTrigger asChild>
          <button
            type="button"
            className="wb-composer-meta__btn"
            aria-label={`Run on ${triggerLabel}`}
            title={`Run on: ${triggerLabel}`}
          >
            <TriggerIcon size={11} strokeWidth={1.75} className="wb-composer-meta__icon" aria-hidden="true" />
            <span className="wb-composer-meta__label">{triggerLabel}</span>
            <ChevronDown size={10} strokeWidth={1.75} className="wb-composer-meta__arrow" aria-hidden="true" />
          </button>
        </MenuTrigger>

        <MenuPortal>
          <MenuContent
            className="app-dropdown dropdown-menu wb-composer-meta__menu wb-composer-meta__menu--runon"
            side={preferredPosition === "above" ? "top" : "bottom"}
            align="start"
            sideOffset={6}
            collisionPadding={{ top: 8, right: 8, bottom: 38, left: 8 }}
            aria-label="Run on"
          >
            <MenuLabel className="model-selector__section">Run on</MenuLabel>

            <MenuItem
              className={"app-dropdown__item" + (isLocalMainActive ? " app-dropdown__item--active" : "")}
              onSelect={() => void handleSelectLocal()}
            >
              <span className="app-dropdown__item-icon" aria-hidden="true">
                <Laptop size={14} strokeWidth={1.75} />
              </span>
              <span className="app-dropdown__item-label">This Computer</span>
              {isLocalMainActive && (
                <span className="app-dropdown__item-check" aria-hidden="true">
                  <Check size={13} strokeWidth={2} />
                </span>
              )}
            </MenuItem>

            <MenuSub>
              <MenuSubTrigger className="app-dropdown__item">
                <span className="app-dropdown__item-icon" aria-hidden="true">
                  <Monitor size={14} strokeWidth={1.75} />
                </span>
                <span className="app-dropdown__item-label">Remote Machine</span>
                <ChevronRight size={13} strokeWidth={1.75} className="model-selector__subarrow" aria-hidden="true" />
              </MenuSubTrigger>
              <MenuPortal>
                <MenuSubContent
                  className="app-dropdown dropdown-menu app-dropdown__submenu"
                  sideOffset={6}
                  collisionPadding={8}
                  aria-label="Remote machines"
                >
                  <div className="app-dropdown__search">
                    <Search size={13} strokeWidth={1.75} aria-hidden="true" />
                    <input
                      type="text"
                      value={sshQuery}
                      onChange={(e) => setSshQuery(e.target.value)}
                      placeholder="Search Remote Machines..."
                      aria-label="Search Remote Machines"
                      onKeyDown={(e) => e.stopPropagation()}
                    />
                  </div>
                  {filteredSshHosts.length === 0 ? (
                    <div className="app-dropdown__empty">
                      {sshHosts.length === 0
                        ? "No SSH hosts in ~/.ssh/config"
                        : "No matching SSH hosts"}
                    </div>
                  ) : (
                    filteredSshHosts.map((h) => (
                      <MenuItem
                        key={h.alias}
                        className="app-dropdown__item"
                        disabled={busy}
                        onSelect={() =>
                          void handleConnectSshHost({
                            host: h.alias,
                            user: h.user,
                            port: h.port,
                            label: h.alias,
                          })
                        }
                      >
                        <span className="app-dropdown__item-icon" aria-hidden="true">
                          <Monitor size={13} strokeWidth={1.75} />
                        </span>
                        <span className="app-dropdown__item-label">{h.alias}</span>
                      </MenuItem>
                    ))
                  )}
                  <MenuSeparator className="app-dropdown__divider" />
                  <MenuItem
                    className="app-dropdown__item"
                    disabled={busy}
                    onSelect={() => {
                      setOpen(false);
                      setSshDialogOpen(true);
                    }}
                  >
                    <span className="app-dropdown__item-icon" aria-hidden="true">
                      <Terminal size={14} strokeWidth={1.75} />
                    </span>
                    <span className="app-dropdown__item-label">Connect via SSH</span>
                  </MenuItem>
                </MenuSubContent>
              </MenuPortal>
            </MenuSub>

            <MenuSeparator className="app-dropdown__divider" />

            <MenuItem
              className="app-dropdown__item"
              disabled={!cwd || worktrees.length === 0 || busy}
              title={
                !cwd || worktrees.length === 0
                  ? "Open a Git repository workspace to create a worktree"
                  : "Create an isolated Git worktree"
              }
              onSelect={() => {
                if (!cwd || worktrees.length === 0) return;
                setOpen(false);
                setWorktreeDialogOpen(true);
              }}
            >
              <span className="app-dropdown__item-icon" aria-hidden="true">
                <Plus size={14} strokeWidth={1.75} />
              </span>
              <span className="app-dropdown__item-label">New Worktree</span>
            </MenuItem>

            {secondaryWorktrees.length > 0 && (
              <>
                <MenuSeparator className="app-dropdown__divider" />
                <MenuLabel className="model-selector__section">Worktrees</MenuLabel>
                {secondaryWorktrees.map((wt) => {
                  const active = Boolean(cwd && normalizePathKey(wt.path) === normalizePathKey(cwd));
                  return (
                    <MenuItem
                      key={wt.path}
                      className={"app-dropdown__item" + (active ? " app-dropdown__item--active" : "")}
                      onSelect={() => {
                        void ninsorAgentSetExecutionTarget(
                          { kind: "worktree", path: wt.path, ...(wt.branch ? { branch: wt.branch } : {}) },
                          sessionId,
                        )
                          .then(setSessionTarget)
                          .catch(() => setSessionTarget({ kind: "worktree", path: wt.path }));
                        onSelectWorkspace?.(wt.path);
                        setOpen(false);
                      }}
                    >
                      <span className="app-dropdown__item-icon" aria-hidden="true">
                        <GitFork size={13} strokeWidth={1.75} />
                      </span>
                      <span className="app-dropdown__item-label">{wt.branch}</span>
                      {active && (
                        <span className="app-dropdown__item-check" aria-hidden="true">
                          <Check size={13} strokeWidth={2} />
                        </span>
                      )}
                    </MenuItem>
                  );
                })}
              </>
            )}
          </MenuContent>
        </MenuPortal>
      </Menu>

      <PromptDialog
        open={sshDialogOpen}
        title="Connect via SSH"
        description="Enter an SSH target (e.g. user@host or ssh user@host -p 22)."
        placeholder="user@example.com"
        confirmLabel={busy ? "Connecting..." : "Connect"}
        busy={busy}
        validate={(value) => (parseSshTarget(value) ? null : "Enter a valid SSH target")}
        onConfirm={(value) => {
          const parsed = parseSshTarget(value);
          if (!parsed) return;
          void handleConnectSshHost(parsed);
        }}
        onCancel={() => {
          if (!busy) setSshDialogOpen(false);
        }}
      />

      <PromptDialog
        open={worktreeDialogOpen}
        title="New Worktree"
        description="Create an isolated Git worktree and open it in this workspace."
        placeholder="feature-worktree"
        defaultValue={`task-${new Date().toISOString().slice(11, 16).replace(":", "")}`}
        confirmLabel={busy ? "Creating..." : "Create Worktree"}
        busy={busy}
        validate={(value) => (value.trim() ? null : "Worktree name is required")}
        onConfirm={(value) => void handleCreateWorktree(value)}
        onCancel={() => {
          if (!busy) setWorktreeDialogOpen(false);
        }}
      />
    </div>
  );
}
