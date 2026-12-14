/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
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
import { DropdownMenu, DropdownMenuDivider } from "@app/ui-primitives";
import { PromptDialog } from "@app/ui-dialogs";
import { invoke } from "@app/platform/electron-api";
import { useSessionStore } from "@app/ui-state/session-store";
import {
  piGetExecutionTarget,
  piSetExecutionTarget,
  type SessionExecutionTarget,
} from "@app/ui-contract/pi-client";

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

function parseSshInput(raw: string): { host: string; user?: string; port: number } | null {
  let text = raw.trim();
  if (!text) return null;
  if (/^ssh\s+/i.test(text)) {
    text = text.replace(/^ssh\s+/i, "").trim();
  }
  let port = 22;
  const portMatch = text.match(/(?:^|\s)-p\s+(\d+)(?:\s|$)/i);
  if (portMatch) {
    port = Number.parseInt(portMatch[1]!, 10);
    text = text.replace(portMatch[0], " ").trim();
  }
  const token = text.split(/\s+/)[0] ?? "";
  if (!token) return null;
  let user: string | undefined;
  let hostPart = token;
  const atIdx = token.lastIndexOf("@");
  if (atIdx > 0) {
    user = token.slice(0, atIdx).trim() || undefined;
    hostPart = token.slice(atIdx + 1).trim();
  }
  const colonIdx = hostPart.lastIndexOf(":");
  if (colonIdx > 0 && /^\d+$/.test(hostPart.slice(colonIdx + 1))) {
    port = Number.parseInt(hostPart.slice(colonIdx + 1), 10);
    hostPart = hostPart.slice(0, colonIdx).trim();
  }
  if (!hostPart || !Number.isFinite(port) || port < 1 || port > 65535) return null;
  return { host: hostPart, user, port };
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
  const [remoteOpen, setRemoteOpen] = useState(false);
  const [remotePos, setRemotePos] = useState<{ left: number; top: number }>({ left: 0, top: 0 });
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
    void piGetExecutionTarget(sessionId).then((target) => {
      if (!cancelled) setSessionTarget(target);
    });
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  const remoteRowRef = useRef<HTMLButtonElement>(null);
  const remoteMenuRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelCloseRemote = () => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const scheduleCloseRemote = () => {
    cancelCloseRemote();
    closeTimerRef.current = setTimeout(() => setRemoteOpen(false), 150);
  };

  useEffect(() => () => cancelCloseRemote(), []);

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
      setRemoteOpen(false);
      setSshQuery("");
      return;
    }
    void loadWorktrees();
    void loadSshHosts();
  }, [open, loadWorktrees, loadSshHosts]);

  const openRemoteSubmenu = () => {
    cancelCloseRemote();
    const row = remoteRowRef.current;
    if (!row) return;
    const rect = row.getBoundingClientRect();
    setRemotePos({ left: rect.right + 6, top: rect.top });
    setRemoteOpen(true);
  };

  useLayoutEffect(() => {
    const menu = remoteMenuRef.current;
    const row = remoteRowRef.current;
    if (!remoteOpen || !menu || !row) return;
    const rowRect = row.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();
    const maxBottom = window.innerHeight - 16;
    const clampedTop = Math.max(8, Math.min(rowRect.top, maxBottom - menuRect.height));
    const preferRight = rowRect.right + 6 + menuRect.width <= window.innerWidth - 8;
    const clampedLeft = preferRight
      ? rowRect.right + 6
      : Math.max(8, rowRect.left - menuRect.width - 6);
    if (clampedTop !== remotePos.top || clampedLeft !== remotePos.left) {
      setRemotePos({ left: clampedLeft, top: clampedTop });
    }
  }, [remoteOpen, remotePos.left, remotePos.top, sshHosts.length, sshQuery]);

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
    const next = await piSetExecutionTarget({ kind: "local" }, sessionId).catch(() => ({ kind: "local" as const }));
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
      const persisted = await piSetExecutionTarget(nextTarget, sessionId).catch(() => nextTarget);
      setSessionTarget(persisted);
      setOpen(false);
      setRemoteOpen(false);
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
      const persisted = await piSetExecutionTarget(nextWt, sessionId).catch(() => nextWt);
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
      <DropdownMenu
        open={open}
        onOpenChange={setOpen}
        onClose={() => setOpen(false)}
        trigger={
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
        }
        className="wb-composer-meta__menu wb-composer-meta__menu--runon"
        preferredPosition={preferredPosition}
        align="left"
        ariaLabel="Run on"
        subMenuRef={remoteMenuRef}
        repositionDeps={[secondaryWorktrees.length, activeWorktree?.path, activeRemoteTarget]}
      >
        <div className="model-selector__section">Run on</div>
        <button
          type="button"
          className={"app-dropdown__item" + (isLocalMainActive ? " app-dropdown__item--active" : "")}
          onClick={() => void handleSelectLocal()}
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
        </button>

        <button
          ref={remoteRowRef}
          type="button"
          className={"app-dropdown__item" + (remoteOpen ? " app-dropdown__item--active" : "")}
          onMouseEnter={openRemoteSubmenu}
          onMouseLeave={scheduleCloseRemote}
          onClick={() => {
            if (remoteOpen) setRemoteOpen(false);
            else openRemoteSubmenu();
          }}
        >
          <span className="app-dropdown__item-icon" aria-hidden="true">
            <Monitor size={14} strokeWidth={1.75} />
          </span>
          <span className="app-dropdown__item-label">Remote Machine</span>
          <ChevronRight size={13} strokeWidth={1.75} className="model-selector__subarrow" aria-hidden="true" />
        </button>

        <DropdownMenuDivider />

        <button
          type="button"
          className="app-dropdown__item"
          disabled={!cwd || worktrees.length === 0 || busy}
          title={
            !cwd || worktrees.length === 0
              ? "Open a Git repository workspace to create a worktree"
              : "Create an isolated Git worktree"
          }
          onClick={() => {
            if (!cwd || worktrees.length === 0) return;
            setOpen(false);
            setWorktreeDialogOpen(true);
          }}
        >
          <span className="app-dropdown__item-icon" aria-hidden="true">
            <Plus size={14} strokeWidth={1.75} />
          </span>
          <span className="app-dropdown__item-label">New Worktree</span>
        </button>

        {secondaryWorktrees.length > 0 && (
          <>
            <DropdownMenuDivider />
            <div className="model-selector__section">Worktrees</div>
            {secondaryWorktrees.map((wt) => {
              const active = Boolean(cwd && normalizePathKey(wt.path) === normalizePathKey(cwd));
              return (
                <button
                  key={wt.path}
                  type="button"
                  className={"app-dropdown__item" + (active ? " app-dropdown__item--active" : "")}
                  onClick={() => {
                    void piSetExecutionTarget(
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
                </button>
              );
            })}
          </>
        )}
      </DropdownMenu>

      {open &&
        remoteOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={remoteMenuRef}
            className="app-dropdown app-dropdown__submenu"
            style={{ position: "fixed", left: remotePos.left, top: remotePos.top }}
            role="menu"
            aria-label="Remote machines"
            onMouseEnter={cancelCloseRemote}
            onMouseLeave={scheduleCloseRemote}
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
                <button
                  key={h.alias}
                  type="button"
                  className="app-dropdown__item"
                  disabled={busy}
                  onClick={() =>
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
                </button>
              ))
            )}
            <DropdownMenuDivider />
            <button
              type="button"
              className="app-dropdown__item"
              disabled={busy}
              onClick={() => {
                setRemoteOpen(false);
                setOpen(false);
                setSshDialogOpen(true);
              }}
            >
              <span className="app-dropdown__item-icon" aria-hidden="true">
                <Terminal size={14} strokeWidth={1.75} />
              </span>
              <span className="app-dropdown__item-label">Connect via SSH</span>
            </button>
          </div>,
          document.body,
        )}

      <PromptDialog
        open={sshDialogOpen}
        title="Connect via SSH"
        description="Enter an SSH target (e.g. user@host or ssh user@host -p 22)."
        placeholder="user@example.com"
        confirmLabel={busy ? "Connecting..." : "Connect"}
        busy={busy}
        validate={(value) => (parseSshInput(value) ? null : "Enter a valid SSH target")}
        onConfirm={(value) => {
          const parsed = parseSshInput(value);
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
