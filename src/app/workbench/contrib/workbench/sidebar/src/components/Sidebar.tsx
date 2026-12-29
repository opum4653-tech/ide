/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useState, useCallback, useEffect, useRef, useMemo, type ReactNode } from "react";
import {
  Archive,
  ArchiveRestore,
  ArrowRightLeft,
  Bell,
  BellOff,
  BookOpen,
  Check,
  ChevronRight,
  Copy,
  ExternalLink,
  Folder,
  FolderOpen,
  FolderPlus,
  GitFork,
  Home,
  Layers,
  ListFilter,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { useSessionsStore } from "@/stores/sessionsStore";
import { useKeybindingLabel } from "@app/keybinding";
import { useSessionStore } from "@app/state/sessionStore";
import { useProjectsStore } from "@app/state/projectsStore";
import { setToast } from "@app/state/toastStore";
import { IS_MACOS } from "@app/platform/platform";
import { openOne } from "@app/platform/electronApi";
import { Spinner } from "@app/primitives";
import {
  ninsorAgentCreateWorkspace,
  ninsorAgentDeleteSession,
  ninsorAgentDeleteWorkspace,
  ninsorAgentListSessions,
  ninsorAgentListWorkspaceRegistry,
  ninsorAgentListWorkspaces,
  ninsorAgentNewSession,
  ninsorAgentRenameSession,
  ninsorAgentRenameWorkspace,
  ninsorAgentSetSessionArchived,
  ninsorAgentSetSessionPinned,
  sessionFork,
} from "@app/contract/ninsorAgentClient";
import { GlobalWarningDialog } from "@app/dialogs";
import { DropdownMenu, DropdownMenuDivider, Skeleton } from "@app/primitives";
import type { SessionStatus, SessionSummary } from "@app/sharedTypes";
import {
  SidebarToggleIcon,
  WbExpertNavIcon,
  WbAutomationNavIcon,
  WbSettingsIcon,
} from "@app/primitives/icons";
import { APP_BRAND_NAME } from "@app/platform/appVersion";
import { useRendererSlot } from "@/lib/runtime/rendererPluginRuntime";
import { RendererSlotView } from "@app/workbench";
import {
  buildGroupedRepositories,
  normalizeWorkspacePath,
  type SidebarRepoGroup,
} from "../controller/workspaceGrouping";

type GroupingMode = "repository" | "date" | "none";
type OrderingMode = "updated" | "title";
type SourceFilter = "all" | "folder" | "subagent" | "general";

interface SidebarPrefs {
  grouping: GroupingMode;
  ordering: OrderingMode;
  showStatusDot: boolean;
  showTime: boolean;
  showEmptyRepos: boolean;
  sourceFilter: SourceFilter;
}

const PREFS_KEY = "app.sidebar.prefs";
const READ_KEY = "app.sidebar.readIds";

const DEFAULT_PREFS: SidebarPrefs = {
  grouping: "repository",
  ordering: "updated",
  showStatusDot: true,
  showTime: true,
  showEmptyRepos: true,
  sourceFilter: "all",
};

function loadPrefs(): SidebarPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    return { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<SidebarPrefs>) };
  } catch {
    return DEFAULT_PREFS;
  }
}

function savePrefs(prefs: SidebarPrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

function loadReadIds(): Set<string> {
  try {
    const raw = localStorage.getItem(READ_KEY);
    if (!raw) return new Set();
    return new Set(JSON.parse(raw) as string[]);
  } catch {
    return new Set();
  }
}

function saveReadIds(ids: Set<string>): void {
  try {
    localStorage.setItem(READ_KEY, JSON.stringify([...ids].slice(-500)));
  } catch {
    // ignore storage errors
  }
}

function focusAdjacentConvRow(current: HTMLElement, dir: "up" | "down" | "first" | "last"): void {
  const rows = Array.from(document.querySelectorAll<HTMLElement>(".sidebar__conv")).filter(
    (el) => !el.hidden && el.style.display !== "none",
  );
  if (rows.length === 0) return;
  const index = rows.indexOf(current);
  if (index < 0) return;
  let next: number;
  if (dir === "first") next = 0;
  else if (dir === "last") next = rows.length - 1;
  else if (dir === "down") next = Math.min(rows.length - 1, index + 1);
  else next = Math.max(0, index - 1);
  if (next !== index) rows[next]?.focus();
}

function compactRelativeTime(iso: string): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const sec = Math.floor((Date.now() - t) / 1000);
  if (sec < 60) return "now";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h`;
  const day = Math.floor(hr / 24);
  if (day < 30) return `${day}d`;
  const d = new Date(t);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function dateBucketLabel(iso?: string): string {
  if (!iso) return "Older";
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "Older";
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const diffDays = Math.floor((startOfToday - t) / 86_400_000);
  if (t >= startOfToday) return "Today";
  if (diffDays === 0) return "Yesterday";
  if (diffDays < 7) return "Previous 7 days";
  return "Older";
}

export type SidebarNavigate = (label: string, options?: { tab?: string }) => void;

type SessionRowProps = {
  session: SessionSummary;
  isCurrent: boolean;
  isStreaming?: boolean;
  isRead?: boolean;
  showStatusDot?: boolean;
  showTime?: boolean;
  forceRename?: boolean;
  onRenameDone?: () => void;
  onSelect: (sessionId: string, cwd?: string) => void;
  onContextMenu?: (e: React.MouseEvent, session: SessionSummary) => void;
  onTogglePin?: (session: SessionSummary) => void;
  onToggleArchive?: (session: SessionSummary) => void;
  onDelete?: (session: SessionSummary) => void;
  onRename?: (session: SessionSummary, nextTitle: string) => void;
};

export const SessionRow = memo(function SessionRow({
  session,
  isCurrent,
  isStreaming,
  isRead,
  showStatusDot = true,
  showTime = true,
  forceRename,
  onRenameDone,
  onSelect,
  onContextMenu,
  onTogglePin,
  onToggleArchive,
  onDelete,
  onRename,
}: SessionRowProps) {
  const s = session;
  const title = s.title || "Untitled Session";
  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState(title);

  useEffect(() => {
    if (forceRename) {
      setDraftTitle(title);
      setEditing(true);
      onRenameDone?.();
    }
  }, [forceRename, title, onRenameDone]);

  const commitRename = () => {
    const trimmed = draftTitle.trim();
    setEditing(false);
    if (trimmed && trimmed !== title) {
      onRename?.(s, trimmed);
    } else {
      setDraftTitle(title);
    }
  };

  const dotClass =
    isStreaming
      ? "sidebar__conv-dot sidebar__conv-dot--streaming"
      : s.status === "failed"
        ? "sidebar__conv-dot sidebar__conv-dot--failed"
        : s.status === "working" || s.status === "planning"
          ? "sidebar__conv-dot sidebar__conv-dot--active"
          : !isRead
            ? "sidebar__conv-dot sidebar__conv-dot--unread"
            : "sidebar__conv-dot";

  return (
    <div
      className={
        "sidebar__conv" +
        (isCurrent ? " sidebar__conv--active" : "") +
        (isStreaming ? " sidebar__conv--streaming" : "")
      }
      role="button"
      tabIndex={0}
      onClick={() => {
        if (!editing) onSelect(s.sessionId, s.cwd);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onContextMenu?.(e, s);
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        setDraftTitle(title);
        setEditing(true);
      }}
      onKeyDown={(e) => {
        if (editing) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(s.sessionId, s.cwd);
          return;
        }
        if (e.key === "F2") {
          e.preventDefault();
          setDraftTitle(title);
          setEditing(true);
          return;
        }
        if (e.key === "Delete") {
          e.preventDefault();
          onDelete?.(s);
          return;
        }
        if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End") {
          e.preventDefault();
          const dir =
            e.key === "ArrowDown"
              ? "down"
              : e.key === "ArrowUp"
                ? "up"
                : e.key === "Home"
                  ? "first"
                  : "last";
          focusAdjacentConvRow(e.currentTarget as HTMLElement, dir);
        }
      }}
      title={title}
    >
      {showStatusDot && <span className={dotClass} aria-hidden="true" />}
      {editing ? (
        <input
          type="text"
          className="sidebar__conv-rename"
          value={draftTitle}
          autoFocus
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => setDraftTitle(e.target.value)}
          onBlur={commitRename}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commitRename();
            } else if (e.key === "Escape") {
              e.preventDefault();
              setDraftTitle(title);
              setEditing(false);
            }
          }}
        />
      ) : (
        <span className="sidebar__conv-title">{title}</span>
      )}
      {!editing && (
        <span className="sidebar__conv-actions">
          <button
            type="button"
            className="sidebar__conv-action"
            aria-label={s.pinned ? "Unpin session" : "Pin session"}
            title={s.pinned ? "Unpin" : "Pin to top"}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onTogglePin?.(s);
            }}
          >
            {s.pinned ? <PinOff size={13} strokeWidth={1.75} /> : <Pin size={13} strokeWidth={1.75} />}
          </button>
          <button
            type="button"
            className="sidebar__conv-action"
            aria-label={s.archived ? "Unarchive session" : "Archive session"}
            title={s.archived ? "Unarchive" : "Archive"}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onToggleArchive?.(s);
            }}
          >
            {s.archived ? <ArchiveRestore size={13} strokeWidth={1.75} /> : <Archive size={13} strokeWidth={1.75} />}
          </button>
          <button
            type="button"
            className="sidebar__conv-action sidebar__conv-action--danger"
            aria-label="Delete session"
            title="Delete"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onDelete?.(s);
            }}
          >
            <Trash2 size={13} strokeWidth={1.75} />
          </button>
        </span>
      )}
      {!editing && isStreaming ? (
        <span className="sidebar__conv-spinner" aria-label="Agent running" title="Agent running">
          <Spinner size={12} className="sidebar__conv-spinner-icon" label="Agent running" />
        </span>
      ) : !editing && showTime && s.updatedAt ? (
        <span className="sidebar__conv-time">{compactRelativeTime(s.updatedAt)}</span>
      ) : null}
    </div>
  );
});

const STATUS_OPTIONS: readonly { id: SessionStatus; label: string }[] = [
  { id: "working", label: "Working" },
  { id: "planning", label: "Planning" },
  { id: "pending", label: "Pending" },
  { id: "completed", label: "Completed" },
  { id: "failed", label: "Failed" },
];

const SOURCE_OPTIONS: readonly { id: SourceFilter; label: string }[] = [
  { id: "all", label: "All Sources" },
  { id: "folder", label: "Project Folder" },
  { id: "subagent", label: "Subagent" },
  { id: "general", label: "No Repo" },
];

export function Sidebar({
  onNewSession,
  onSelect,
  onNavigate,
  onOpenSearch,
  onOpenSettings,
  onOpenSettingsSection,
  onOpenProject,
  onStartProjectConversation,
  activeWorkspaceCwd,
  onSelectWorkspace,
  onToggleCollapse,
  activeNav,
}: {
  onNewSession: () => void;
  onSelect: (sessionId: string, cwd?: string) => void;
  onNavigate: SidebarNavigate;
  onOpenSearch?: () => void;
  onOpenSettings: () => void;
  onOpenSettingsSection?: (section: string) => void;
  onOpenProject?: (projectId: string) => void;
  onStartProjectConversation?: (projectId: string) => void;
  activeWorkspaceCwd?: string | null;
  onSelectWorkspace?: (cwd: string) => void;
  onToggleCollapse: () => void;
  activeNav: string;
}) {
  const independent = useSessionsStore((state) => state.independent);
  const workspaces = useSessionsStore((state) => state.workspaces);
  const workspaceSessions = useSessionsStore((state) => state.workspaceSessions);
  const homeCwd = useSessionsStore((state) => state.homeCwd);
  const projects = useProjectsStore((state) => state.projects);
  const expanded = useSessionsStore((state) => state.expanded);
  const setExpanded = useSessionsStore((state) => state.setExpanded);
  const sessionsLoading = useSessionsStore((state) => state.loading);
  const currentSessionId = useSessionsStore((state) => state.currentSessionId);
  const filterStatus = useSessionsStore((state) => state.filterStatus);
  const setFilterStatus = useSessionsStore((state) => state.setFilterStatus);
  const showArchived = useSessionsStore((state) => state.showArchived);
  const setShowArchived = useSessionsStore((state) => state.setShowArchived);
  const upsert = useSessionsStore((state) => state.upsert);
  const remove = useSessionsStore((state) => state.remove);
  const storeWorkspaces = useSessionsStore((state) => state.workspaces);
  const setWorkspaces = useSessionsStore((state) => state.setWorkspaces);
  const setWorkspaceSessions = useSessionsStore((state) => state.setWorkspaceSessions);
  const streaming = useSessionStore((state) => state.streaming);
  const runningSessionIds = useSessionStore((state) => state.runningSessionIds);
  const quickOpenShortcut = useKeybindingLabel("workbench.action.quickOpen");
  const unreadCompletedSessionIds = useSessionStore((state) => state.unreadCompletedSessionIds);
  const erroredSessionIds = useSessionStore((state) => state.erroredSessionIds);

  const [prefs, setPrefs] = useState<SidebarPrefs>(loadPrefs);
  const [readIds, setReadIds] = useState<Set<string>>(loadReadIds);
  const [expandedSessionGroups, setExpandedSessionGroups] = useState<Record<string, boolean>>({});
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const [activeSubmenu, setActiveSubmenu] = useState<
    "grouping" | "ordering" | "show" | "status" | "source" | null
  >(null);
  const [renamingRepoKey, setRenamingRepoKey] = useState<string | null>(null);
  const [repoTitleDraft, setRepoTitleDraft] = useState("");
  const [renamingSessionId, setRenamingSessionId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    session: SessionSummary;
    x: number;
    y: number;
    submenu: "move" | "copy" | null;
  } | null>(null);
  const [repoContextMenu, setRepoContextMenu] = useState<{
    repo: SidebarRepoGroup;
    x: number;
    y: number;
  } | null>(null);
  const [pendingDeleteRepo, setPendingDeleteRepo] = useState<SidebarRepoGroup | null>(null);
  const [deletingRepo, setDeletingRepo] = useState(false);
  const [pendingClearNoRepo, setPendingClearNoRepo] = useState(false);
  const [clearingNoRepo, setClearingNoRepo] = useState(false);
  const contextAnchorRef = useRef<HTMLSpanElement | null>(null);
  const repoContextAnchorRef = useRef<HTMLSpanElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const updatePrefs = useCallback((patch: Partial<SidebarPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      savePrefs(next);
      return next;
    });
  }, []);

  const allSessions = useMemo(() => {
    const map = new Map<string, SessionSummary>();
    for (const list of Object.values(workspaceSessions)) {
      for (const s of list) map.set(s.sessionId, s);
    }
    for (const s of independent) {
      if (!map.has(s.sessionId)) map.set(s.sessionId, s);
    }
    return Array.from(map.values());
  }, [independent, workspaceSessions]);

  const filteredSessions = useMemo(() => {
    const matches = allSessions.filter((s) => {
      if (!showArchived && s.archived) return false;
      if (filterStatus && s.status !== filterStatus) return false;
      if (prefs.sourceFilter === "folder" && !s.cwd) return false;
      if (prefs.sourceFilter === "subagent" && s.origin !== "subagent") return false;
      if (prefs.sourceFilter === "general" && (!!s.cwd || s.origin === "subagent")) return false;
      return true;
    });

    return matches.sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      if (prefs.ordering === "title") {
        return (a.title || "Untitled").localeCompare(b.title || "Untitled");
      }
      const ta = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
      const tb = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
      return tb - ta;
    });
  }, [allSessions, filterStatus, prefs.ordering, prefs.sourceFilter, showArchived]);

  const effectiveWorkspaces = storeWorkspaces.length > 0 ? storeWorkspaces : workspaces;

  const groupedByRepo = useMemo(
    () =>
      buildGroupedRepositories({
        workspaces: effectiveWorkspaces,
        projects,
        filteredSessions,
        homeCwd,
        showEmptyRepos: prefs.showEmptyRepos,
      }),
    [effectiveWorkspaces, filteredSessions, homeCwd, prefs.showEmptyRepos, projects],
  );

  const groupedByDate = useMemo(() => {
    const order = ["Today", "Yesterday", "Previous 7 days", "Older"];
    const buckets = new Map<string, SessionSummary[]>();
    for (const label of order) buckets.set(label, []);
    for (const s of filteredSessions) {
      const b = dateBucketLabel(s.updatedAt);
      buckets.get(b)!.push(s);
    }
    return order
      .map((label) => ({ label, sessions: buckets.get(label)! }))
      .filter((g) => g.sessions.length > 0);
  }, [filteredSessions]);

  const handleSelectSession = useCallback(
    (sessionId: string, cwd?: string) => {
      setReadIds((prev) => {
        if (prev.has(sessionId)) return prev;
        const next = new Set(prev);
        next.add(sessionId);
        saveReadIds(next);
        return next;
      });
      onSelect(sessionId, cwd);
    },
    [onSelect],
  );

  const handleTogglePin = useCallback(
    async (session: SessionSummary) => {
      const nextPinned = !session.pinned;
      upsert({ sessionId: session.sessionId, pinned: nextPinned });
      try {
        await ninsorAgentSetSessionPinned(session.sessionId, nextPinned);
      } catch (error) {
        upsert({ sessionId: session.sessionId, pinned: session.pinned });
        setToast(`Failed to ${nextPinned ? "pin" : "unpin"} chat: ${error instanceof Error ? error.message : String(error)}`, { kind: "warning" });
      }
    },
    [upsert],
  );

  const handleToggleArchive = useCallback(
    async (session: SessionSummary) => {
      const nextArchived = !session.archived;
      upsert({ sessionId: session.sessionId, archived: nextArchived });
      try {
        await ninsorAgentSetSessionArchived(session.sessionId, nextArchived);
      } catch (error) {
        upsert({ sessionId: session.sessionId, archived: session.archived });
        setToast(`Failed to ${nextArchived ? "archive" : "unarchive"} chat: ${error instanceof Error ? error.message : String(error)}`, { kind: "warning" });
      }
    },
    [upsert],
  );

  const purgeProjectConversations = useCallback((sessionIds: Iterable<string>) => {
    const ids = new Set(sessionIds);
    if (ids.size === 0) return;
    const projects = useProjectsStore.getState().projects;
    for (const project of projects) {
      for (const id of ids) {
        if (project.conversations.some((conversation) => conversation.sessionId === id)) {
          useProjectsStore.getState().removeConversation(project.id, id);
        }
      }
    }
  }, []);

  const handleDeleteSession = useCallback(
    async (session: SessionSummary) => {
      const id = session.sessionId;
      // Optimistic removal; the store tombstones the id so refetches and late pi events
      // cannot put the chat back while the file deletion is in flight.
      remove(id);
      try {
        const result = await ninsorAgentDeleteSession(id, session.cwd);
        if (result && result.ok === false) {
          throw new Error(result.error ?? "session deletion failed");
        }
        purgeProjectConversations([id]);
        useSessionStore.getState().evictSessionSnapshot(id);
        if (id === currentSessionId) {
          onNewSession();
        }
      } catch (error) {
        // Only restore when the main process did not actually delete the session file.
        const store = useSessionsStore.getState();
        store.unmarkDeleted(id);
        store.upsert({ ...session, cwd: session.cwd || store.homeCwd });
        if (id === currentSessionId) store.setCurrent(id);
        const homeCwd = store.homeCwd;
        const targetCwd = session.cwd || homeCwd;
        const list = targetCwd ? await ninsorAgentListSessions(targetCwd).catch(() => null) : null;
        if (list) {
          if (!session.cwd || session.cwd === homeCwd) {
            useSessionsStore.getState().setIndependent(list);
          } else {
            setWorkspaceSessions(session.cwd, list);
          }
        }
        const message = error instanceof Error ? error.message : String(error);
        setToast(`Failed to remove chat: ${message}`, { kind: "warning" });
        console.warn("[Sidebar] session delete failed, restored:", id, error);
      }
    },
    [currentSessionId, onNewSession, purgeProjectConversations, remove, setWorkspaceSessions],
  );

  const handleRenameSession = useCallback(
    async (session: SessionSummary, nextTitle: string) => {
      upsert({ sessionId: session.sessionId, title: nextTitle });
      try {
        await ninsorAgentRenameSession(session.sessionId, nextTitle, session.cwd);
      } catch (error) {
        upsert({ sessionId: session.sessionId, title: session.title });
        setToast(`Failed to rename chat: ${error instanceof Error ? error.message : String(error)}`, { kind: "warning" });
      }
    },
    [upsert],
  );

  const handleAddRepository = useCallback(async () => {
    try {
      const picked = await openOne({ directory: true, title: "Add Repository / Project Group" });
      if (!picked || typeof picked !== "string") return;
      const created = await ninsorAgentCreateWorkspace(picked).catch(() => null);
      const selectedCwd = created?.workspace?.cwd ?? created?.workspace?.path ?? picked;
      const [registry, sessions] = await Promise.all([
        ninsorAgentListWorkspaceRegistry().catch(() => null),
        ninsorAgentListSessions(selectedCwd).catch(() => []),
      ]);
      setWorkspaces(registry?.items ?? (await ninsorAgentListWorkspaces().catch(() => workspaces)));
      setWorkspaceSessions(selectedCwd, sessions);
      setExpanded(selectedCwd, true);
    } catch {
      // ignore cancelled dialog
    }
  }, [setExpanded, setWorkspaceSessions, setWorkspaces, workspaces]);

  const handleNewChatInRepo = useCallback(
    async (repo: SidebarRepoGroup) => {
      if (!repo.cwd && repo.projectId && onStartProjectConversation) {
        setExpanded(repo.key, true);
        onStartProjectConversation(repo.projectId);
        return;
      }
      if (!repo.cwd) {
        onNewSession();
        return;
      }
      try {
        onSelectWorkspace?.(repo.cwd);
        const newSessionId = await ninsorAgentNewSession(repo.cwd);
        const sessions = await ninsorAgentListSessions(repo.cwd).catch(() => []);
        setWorkspaceSessions(repo.cwd, sessions);
        upsert({
          sessionId: newSessionId,
          cwd: repo.cwd,
          title: "New Chat",
          status: "pending",
          updatedAt: new Date().toISOString(),
        });
        setExpanded(repo.key, true);
        onSelect(newSessionId, repo.cwd);
      } catch {
        onNewSession();
      }
    },
    [onNewSession, onSelect, onSelectWorkspace, onStartProjectConversation, setExpanded, setWorkspaceSessions, upsert],
  );

  useEffect(() => {
    if (!activeWorkspaceCwd) return;
    const targetNorm = normalizeWorkspacePath(activeWorkspaceCwd);
    const matched = effectiveWorkspaces.find((w) => normalizeWorkspacePath(w.cwd) === targetNorm);
    setExpanded(matched?.cwd ?? activeWorkspaceCwd, true);
  }, [activeWorkspaceCwd, effectiveWorkspaces, setExpanded]);

  const handleDeleteRepository = useCallback(
    (repo: SidebarRepoGroup) => {
      setPendingDeleteRepo(repo);
    },
    [],
  );

  const confirmDeleteRepository = useCallback(async () => {
    const repo = pendingDeleteRepo;
    if (!repo || deletingRepo) return;
    setDeletingRepo(true);
    try {
      if (!repo.cwd && repo.projectId) {
        const storeState = useSessionsStore.getState();
        const failedIds: string[] = [];
        const allIds = new Set<string>(repo.sessions.map((s) => s.sessionId));
        for (const sid of allIds) {
          remove(sid);
          if (sid === currentSessionId) onNewSession();
          try {
            const targetCwd = repo.sessions.find((s) => s.sessionId === sid)?.cwd || storeState.homeCwd;
            const result = await ninsorAgentDeleteSession(sid, targetCwd);
            if (result && result.ok === false) throw new Error(result.error ?? "session deletion failed");
          } catch (error) {
            failedIds.push(sid);
            console.warn("[Sidebar] project session delete failed:", sid, error);
          }
        }
        for (const sid of failedIds) storeState.unmarkDeleted(sid);
        useProjectsStore.getState().remove(repo.projectId);
        setPendingDeleteRepo(null);
        return;
      }

      const targetNorm = normalizeWorkspacePath(repo.cwd);
      const diskSessions = await ninsorAgentListSessions(repo.cwd).catch(() => []);
      const storeState = useSessionsStore.getState();

      const allIds = new Set<string>([
        ...repo.sessions.map((s) => s.sessionId),
        ...diskSessions.map((s) => s.sessionId),
        ...allSessions
          .filter((s) => s.cwd && normalizeWorkspacePath(s.cwd) === targetNorm)
          .map((s) => s.sessionId),
      ]);

      for (const [wsKey, list] of Object.entries(storeState.workspaceSessions)) {
        if (normalizeWorkspacePath(wsKey) === targetNorm) {
          for (const s of list) allIds.add(s.sessionId);
          setWorkspaceSessions(wsKey, []);
        }
      }

      const nextIndependent = storeState.independent.filter(
        (s) => !allIds.has(s.sessionId) && (!s.cwd || normalizeWorkspacePath(s.cwd) !== targetNorm),
      );
      if (nextIndependent.length !== storeState.independent.length) {
        storeState.setIndependent(nextIndependent);
      }

      const failedIds: string[] = [];
      for (const sid of allIds) {
        remove(sid);
        if (sid === currentSessionId) onNewSession();
        try {
          const result = await ninsorAgentDeleteSession(sid, repo.cwd);
          if (result && result.ok === false) throw new Error(result.error ?? "session deletion failed");
        } catch (error) {
          failedIds.push(sid);
          console.warn("[Sidebar] repository session delete failed:", sid, error);
        }
      }
      // Keep failed deletions visible on the next reload: their files are still on disk.
      for (const sid of failedIds) useSessionsStore.getState().unmarkDeleted(sid);
      if (failedIds.length === 0) purgeProjectConversations(allIds);
      if (repo.projectId && failedIds.length === 0) {
        useProjectsStore.getState().remove(repo.projectId);
      }
      setWorkspaceSessions(repo.cwd, []);

      let targetId = repo.workspaceId;
      if (!targetId) {
        const reg = await ninsorAgentListWorkspaceRegistry().catch(() => null);
        const found = reg?.items.find(
          (w) => normalizeWorkspacePath(w.cwd) === targetNorm || (w.path && normalizeWorkspacePath(w.path) === targetNorm),
        );
        targetId = found?.workspaceId;
      }
      if (targetId) {
        await ninsorAgentDeleteWorkspace(targetId).catch(() => {});
      }
      const nextWs = await ninsorAgentListWorkspaces().catch(() =>
        workspaces.filter((w) => normalizeWorkspacePath(w.cwd) !== targetNorm),
      );
      setWorkspaces(nextWs.filter((w) => normalizeWorkspacePath(w.cwd) !== targetNorm));
      setPendingDeleteRepo(null);
    } finally {
      setDeletingRepo(false);
    }
  }, [
    allSessions,
    currentSessionId,
    deletingRepo,
    onNewSession,
    pendingDeleteRepo,
    purgeProjectConversations,
    remove,
    setWorkspaceSessions,
    setWorkspaces,
    workspaces,
  ]);

  const handleRenameRepository = useCallback(
    async (repo: SidebarRepoGroup, nextTitle: string) => {
      const trimmed = nextTitle.trim();
      setRenamingRepoKey(null);
      if (!trimmed || trimmed === repo.name) return;
      if (repo.projectId) {
        useProjectsStore.getState().rename(repo.projectId, trimmed);
      }
      if (!repo.cwd) return;
      try {
        let targetId = repo.workspaceId;
        if (!targetId) {
          const registry = await ninsorAgentListWorkspaceRegistry().catch(() => null);
          const norm = normalizeWorkspacePath(repo.cwd);
          const matched = registry?.items.find(
            (w) => normalizeWorkspacePath(w.cwd) === norm,
          );
          targetId =
            matched?.workspaceId ??
            (await ninsorAgentCreateWorkspace(repo.cwd).catch(() => undefined))?.workspace?.workspaceId;
        }
        if (!targetId) return;
        await ninsorAgentRenameWorkspace(targetId, trimmed);
        const wsList = await ninsorAgentListWorkspaces().catch(() => workspaces);
        setWorkspaces(wsList);
      } catch {
        // ignore rename error
      }
    },
    [setWorkspaces, workspaces],
  );

  const handleMarkAllRead = useCallback(() => {
    const next = new Set(readIds);
    for (const s of allSessions) next.add(s.sessionId);
    saveReadIds(next);
    setReadIds(next);
    setFilterMenuOpen(false);
  }, [allSessions, readIds]);

  const handleOpenContextMenu = useCallback(
    (e: React.MouseEvent, session: SessionSummary) => {
      setRepoContextMenu(null);
      setContextMenu({ session, x: e.clientX, y: e.clientY, submenu: null });
    },
    [],
  );

  const handleOpenRepoContextMenu = useCallback(
    (
      e: React.MouseEvent,
      repo: SidebarRepoGroup,
    ) => {
      e.preventDefault();
      e.stopPropagation();
      setContextMenu(null);
      setRepoContextMenu({ repo, x: e.clientX, y: e.clientY });
    },
    [],
  );

  const handleToggleUnread = useCallback(
    (session: SessionSummary) => {
      const isCurrentlyRead = readIds.has(session.sessionId);
      const next = new Set(readIds);
      if (isCurrentlyRead) next.delete(session.sessionId);
      else next.add(session.sessionId);
      saveReadIds(next);
      setReadIds(next);
    },
    [readIds],
  );

  const handleForkSession = useCallback(
    async (session: SessionSummary) => {
      try {
        const forkedId = await sessionFork(session.sessionId, session.cwd);
        if (session.cwd) {
          const list = await ninsorAgentListSessions(session.cwd).catch(() => []);
          setWorkspaceSessions(session.cwd, list);
        }
        onSelect(forkedId, session.cwd);
      } catch {
        // ignore fork error
      }
    },
    [onSelect, setWorkspaceSessions],
  );

  const handleMoveToRepo = useCallback(
    async (session: SessionSummary, targetCwd: string) => {
      if (session.cwd === targetCwd) return;
      try {
        const newId = await ninsorAgentNewSession(targetCwd);
        if (session.title) {
          await ninsorAgentRenameSession(newId, session.title, targetCwd).catch(() => {});
        }
        remove(session.sessionId);
        const deleteResult = await ninsorAgentDeleteSession(session.sessionId, session.cwd).catch((error: unknown) => ({ ok: false, error: String(error) }));
        if (deleteResult.ok === false) {
          useSessionsStore.getState().unmarkDeleted(session.sessionId);
        } else {
          purgeProjectConversations([session.sessionId]);
        }
        const list = await ninsorAgentListSessions(targetCwd).catch(() => []);
        setWorkspaceSessions(targetCwd, list);
        setExpanded(targetCwd, true);
        onSelect(newId, targetCwd);
      } catch {
        // ignore move error
      }
    },
    [onSelect, purgeProjectConversations, remove, setExpanded, setWorkspaceSessions],
  );

  const handleArchiveAllBelow = useCallback(
    async (session: SessionSummary) => {
      const sameGroup = filteredSessions.filter((s) => (s.cwd || "") === (session.cwd || ""));
      const idx = sameGroup.findIndex((s) => s.sessionId === session.sessionId);
      if (idx < 0) return;
      const targets = sameGroup.slice(idx + 1);
      for (const item of targets) {
        upsert({ sessionId: item.sessionId, archived: true });
        void ninsorAgentSetSessionArchived(item.sessionId, true).catch(() => {});
      }
    },
    [filteredSessions, upsert],
  );

  const renderConv = (session: SessionSummary) => {
    const rowHasError = erroredSessionIds.has(session.sessionId);
    const effectiveSession = rowHasError && session.status !== "failed"
      ? { ...session, status: "failed" as const }
      : session;
    return (
    <SessionRow
      key={session.sessionId}
      session={effectiveSession}
      isCurrent={session.sessionId === currentSessionId}
      isStreaming={(session.sessionId === currentSessionId && streaming) || runningSessionIds.has(session.sessionId)}
      isRead={(readIds.has(session.sessionId) || session.sessionId === currentSessionId) && !unreadCompletedSessionIds.has(session.sessionId)}
      showStatusDot={prefs.showStatusDot}
      showTime={prefs.showTime}
      forceRename={renamingSessionId === session.sessionId}
      onRenameDone={() => setRenamingSessionId(null)}
      onSelect={handleSelectSession}
      onContextMenu={handleOpenContextMenu}
      onTogglePin={(s) => void handleTogglePin(s)}
      onToggleArchive={(s) => void handleToggleArchive(s)}
      onDelete={(s) => void handleDeleteSession(s)}
      onRename={(s, nextTitle) => void handleRenameSession(s, nextTitle)}
    />
    );
  };

  const renderSessionGroupItems = (groupKey: string, list: readonly SessionSummary[]) => {
    const MAX_VISIBLE = 40;
    if (expandedSessionGroups[groupKey] || list.length <= MAX_VISIBLE) {
      return list.map(renderConv);
    }
    const visible = list.slice(0, MAX_VISIBLE);
    const seen = new Set(visible.map((s) => s.sessionId));
    for (let i = MAX_VISIBLE; i < list.length; i++) {
      const s = list[i];
      if (s && (s.sessionId === currentSessionId || runningSessionIds.has(s.sessionId)) && !seen.has(s.sessionId)) {
        visible.push(s);
        seen.add(s.sessionId);
      }
    }
    const hiddenCount = Math.max(0, list.length - visible.length);
    return (
      <>
        {visible.map(renderConv)}
        {hiddenCount > 0 && (
          <button
            type="button"
            className="sidebar__conv sidebar__conv--show-more"
            onClick={() =>
              setExpandedSessionGroups((prev) => ({ ...prev, [groupKey]: true }))
            }
          >
            <span className="sidebar__conv-title">Show {hiddenCount} older chats</span>
          </button>
        )}
      </>
    );
  };

  const hasActiveFilter =
    Boolean(filterStatus) || prefs.sourceFilter !== "all" || showArchived;

  const groupingLabel =
    prefs.grouping === "repository"
      ? "Repository"
      : prefs.grouping === "date"
        ? "Date"
        : "None";

  return (
    <aside className="sidebar">
      <div className="sidebar__logo-row" data-testid="sidebar-header">
        <span className="sidebar__brand">
          <span className="sidebar__brand-name">{APP_BRAND_NAME}</span>
        </span>
        <div className="sidebar__logo-spacer" {...(IS_MACOS ? { "data-app-drag": true } : {})} />
        <div className="sidebar__header-actions">
          <button
            type="button"
            className="sidebar__icon-btn"
            aria-label="Search"
            title={quickOpenShortcut ? `Search (${quickOpenShortcut})` : "Search"}
            data-testid="sidebar-search-toggle"
            onClick={() => onOpenSearch?.()}
          >
            <Search size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
          <SidebarHeaderActions onToggleSidebar={onToggleCollapse} />
        </div>
      </div>
      <nav className="sidebar__nav">
        <button
          type="button"
          className={
            "sidebar__nav-item" + (activeNav === "New Chat" ? " sidebar__nav-item--active" : "")
          }
          onClick={onNewSession}
          aria-label="New Chat"
        >
          <Plus size={15} strokeWidth={1.8} aria-hidden="true" />
          <span>New Chat</span>
        </button>
        <button
          type="button"
          className={
            "sidebar__nav-item" + (activeNav === "Library" ? " sidebar__nav-item--active" : "")
          }
          onClick={() => onNavigate("Library")}
          aria-label="Library"
          data-testid="sidebar-nav-library"
        >
          <BookOpen size={15} strokeWidth={1.8} aria-hidden="true" />
          <span>Library</span>
        </button>
        <button
          type="button"
          className={
            "sidebar__nav-item" + (activeNav === "Customize" ? " sidebar__nav-item--active" : "")
          }
          onClick={() => onNavigate("Customize")}
          aria-label="Customize"
          data-testid="sidebar-nav-customize"
        >
          <SlidersHorizontal size={15} strokeWidth={1.8} aria-hidden="true" />
          <span>Customize</span>
        </button>
      </nav>

      <div className="sidebar__scroll" ref={scrollRef} data-testid="sidebar-scroll">
        <div className="sidebar__scroll-inner" data-testid="sidebar-scroll-inner">
          <div className="sidebar__section-head">
            <span className="sidebar__section-title">Repositories</span>
            <div className="sidebar__section-actions">
              <DropdownMenu
                open={filterMenuOpen}
                onOpenChange={(next) => {
                  setFilterMenuOpen(next);
                  if (!next) setActiveSubmenu(null);
                }}
                onClose={() => {
                  setFilterMenuOpen(false);
                  setActiveSubmenu(null);
                }}
                preferredPosition="below"
                align="left"
                role="menu"
                ariaLabel="Repository view and filter options"
                className="sidebar-filter-menu"
                trigger={
                  <button
                    type="button"
                    className={
                      "sidebar__section-btn" +
                      (filterMenuOpen || hasActiveFilter ? " sidebar__section-btn--active" : "")
                    }
                    aria-label="Filter and view options"
                    title="Filter & view options"
                  >
                    <ListFilter size={14} strokeWidth={1.75} />
                  </button>
                }
              >
                <FilterSubmenuRow
                  label="Grouping"
                  value={groupingLabel}
                  open={activeSubmenu === "grouping"}
                  onOpen={() => setActiveSubmenu("grouping")}
                >
                  {(["repository", "date", "none"] as const).map((g) => (
                    <button
                      key={g}
                      type="button"
                      className="app-dropdown__item"
                      onClick={() => updatePrefs({ grouping: g })}
                    >
                      <span className="app-dropdown__item-label">
                        {g === "repository" ? "Repository" : g === "date" ? "Date" : "None"}
                      </span>
                      {prefs.grouping === g && <Check size={14} />}
                    </button>
                  ))}
                </FilterSubmenuRow>

                <FilterSubmenuRow
                  label="Ordering"
                  value={prefs.ordering === "updated" ? "Updated" : "Title"}
                  open={activeSubmenu === "ordering"}
                  onOpen={() => setActiveSubmenu("ordering")}
                >
                  <button
                    type="button"
                    className="app-dropdown__item"
                    onClick={() => updatePrefs({ ordering: "updated" })}
                  >
                    <span className="app-dropdown__item-label">Updated</span>
                    {prefs.ordering === "updated" && <Check size={14} />}
                  </button>
                  <button
                    type="button"
                    className="app-dropdown__item"
                    onClick={() => updatePrefs({ ordering: "title" })}
                  >
                    <span className="app-dropdown__item-label">Title (A–Z)</span>
                    {prefs.ordering === "title" && <Check size={14} />}
                  </button>
                </FilterSubmenuRow>

                <FilterSubmenuRow
                  label="Show"
                  open={activeSubmenu === "show"}
                  onOpen={() => setActiveSubmenu("show")}
                >
                  <button
                    type="button"
                    className="app-dropdown__item"
                    onClick={() => updatePrefs({ showStatusDot: !prefs.showStatusDot })}
                  >
                    <span className="app-dropdown__item-label">Status dot</span>
                    {prefs.showStatusDot && <Check size={14} />}
                  </button>
                  <button
                    type="button"
                    className="app-dropdown__item"
                    onClick={() => updatePrefs({ showTime: !prefs.showTime })}
                  >
                    <span className="app-dropdown__item-label">Relative time</span>
                    {prefs.showTime && <Check size={14} />}
                  </button>
                  <button
                    type="button"
                    className="app-dropdown__item"
                    onClick={() => updatePrefs({ showEmptyRepos: !prefs.showEmptyRepos })}
                  >
                    <span className="app-dropdown__item-label">Empty repositories</span>
                    {prefs.showEmptyRepos && <Check size={14} />}
                  </button>
                </FilterSubmenuRow>

                <DropdownMenuDivider />
                <div className="sidebar-filter-menu__heading">Filters</div>

                <FilterSubmenuRow
                  label="Status"
                  value={filterStatus ?? undefined}
                  open={activeSubmenu === "status"}
                  onOpen={() => setActiveSubmenu("status")}
                >
                  <button
                    type="button"
                    className="app-dropdown__item"
                    onClick={() => setFilterStatus(null)}
                  >
                    <span className="app-dropdown__item-label">All</span>
                    {filterStatus === null && <Check size={14} />}
                  </button>
                  {STATUS_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className="app-dropdown__item"
                      onClick={() =>
                        setFilterStatus(filterStatus === opt.id ? null : opt.id)
                      }
                    >
                      <span className="app-dropdown__item-label">{opt.label}</span>
                      {filterStatus === opt.id && <Check size={14} />}
                    </button>
                  ))}
                </FilterSubmenuRow>

                <FilterSubmenuRow
                  label="Source"
                  value={
                    prefs.sourceFilter === "all"
                      ? undefined
                      : SOURCE_OPTIONS.find((o) => o.id === prefs.sourceFilter)?.label
                  }
                  open={activeSubmenu === "source"}
                  onOpen={() => setActiveSubmenu("source")}
                >
                  {SOURCE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className="app-dropdown__item"
                      onClick={() => updatePrefs({ sourceFilter: opt.id })}
                    >
                      <span className="app-dropdown__item-label">{opt.label}</span>
                      {prefs.sourceFilter === opt.id && <Check size={14} />}
                    </button>
                  ))}
                </FilterSubmenuRow>

                <button
                  type="button"
                  className="app-dropdown__item"
                  onClick={() => setShowArchived(!showArchived)}
                >
                  <span className="app-dropdown__item-label">Archived</span>
                  {showArchived && <Check size={14} />}
                </button>

                <DropdownMenuDivider />

                <button
                  type="button"
                  className="app-dropdown__item"
                  onClick={handleMarkAllRead}
                >
                  <span className="app-dropdown__item-label">Mark All as Read</span>
                </button>
              </DropdownMenu>

              <button
                type="button"
                className="sidebar__section-btn"
                aria-label="Add repository group"
                title="Add repository / project group"
                onClick={() => void handleAddRepository()}
              >
                <FolderPlus size={14} strokeWidth={1.75} />
              </button>
            </div>
          </div>

          <div className="sidebar__group" aria-busy={sessionsLoading && allSessions.length === 0}>
            {sessionsLoading && allSessions.length === 0 &&
              Array.from({ length: 5 }, (_, index) => (
                <div key={index} className="sidebar__conv sidebar__conv--loading" aria-hidden="true">
                  <Skeleton width="72%" height={12} />
                </div>
              ))}

            {!sessionsLoading && filteredSessions.length === 0 && groupedByRepo.repos.length === 0 && (
              <div className="sidebar__empty">No conversations</div>
            )}

            {prefs.grouping === "repository" && (
              <>
                {groupedByRepo.repos.map((repo) => {
                  const isOpen = expanded[repo.key] !== false;
                  const isRenaming = renamingRepoKey === repo.key;
                  const canRename = Boolean(repo.workspaceId || repo.projectId);
                  const isActiveRepo = Boolean(
                    activeWorkspaceCwd &&
                      repo.cwd &&
                      normalizeWorkspacePath(repo.cwd) === normalizeWorkspacePath(activeWorkspaceCwd),
                  );
                  return (
                    <div key={repo.key} className="sidebar__repo-group">
                      <div
                        className={
                          "sidebar__repo-row" +
                          (isActiveRepo ? " sidebar__repo-row--active" : "")
                        }
                        onContextMenu={(e) => handleOpenRepoContextMenu(e, repo)}
                      >
                        <button
                          type="button"
                          className="sidebar__repo-chevron-btn"
                          aria-label={isOpen ? `Collapse ${repo.name}` : `Expand ${repo.name}`}
                          aria-expanded={isOpen}
                          onClick={(e) => {
                            e.stopPropagation();
                            setExpanded(repo.key, !isOpen);
                          }}
                        >
                          <ChevronRight
                            size={12}
                            strokeWidth={1.75}
                            className={"sidebar__repo-chevron" + (isOpen ? " sidebar__repo-chevron--open" : "")}
                            aria-hidden="true"
                          />
                        </button>
                        <button
                          type="button"
                          className="sidebar__repo-toggle"
                          aria-current={isActiveRepo ? "location" : undefined}
                          onClick={() => {
                            if (isRenaming) return;
                            if (repo.cwd && onSelectWorkspace) {
                              onSelectWorkspace(repo.cwd);
                              setExpanded(repo.key, true);
                            } else {
                              setExpanded(repo.key, !isOpen);
                            }
                          }}
                          onDoubleClick={(e) => {
                            if (!canRename) return;
                            e.stopPropagation();
                            setRepoTitleDraft(repo.name);
                            setRenamingRepoKey(repo.key);
                          }}
                          title={repo.cwd || `${repo.name} (Project)`}
                        >
                          {repo.kind === "project" ? (
                            <Layers size={14} strokeWidth={1.75} className="sidebar__repo-icon" />
                          ) : isOpen || isActiveRepo ? (
                            <FolderOpen size={14} strokeWidth={1.75} className="sidebar__repo-icon" />
                          ) : (
                            <Folder size={14} strokeWidth={1.75} className="sidebar__repo-icon" />
                          )}
                          {isRenaming ? (
                            <input
                              type="text"
                              className="sidebar__conv-rename"
                              value={repoTitleDraft}
                              autoFocus
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => setRepoTitleDraft(e.target.value)}
                              onBlur={() => void handleRenameRepository(repo, repoTitleDraft)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  void handleRenameRepository(repo, repoTitleDraft);
                                } else if (e.key === "Escape") {
                                  e.preventDefault();
                                  setRenamingRepoKey(null);
                                }
                              }}
                            />
                          ) : (
                            <span className="sidebar__repo-name">{repo.name}</span>
                          )}
                        </button>
                        <span className="sidebar__repo-actions">
                          {repo.projectId && onOpenProject && (
                            <button
                              type="button"
                              className="sidebar__conv-action"
                              aria-label={`Open project ${repo.name}`}
                              title={`Open project ${repo.name}`}
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenProject(repo.projectId!);
                              }}
                            >
                              <ExternalLink size={12} strokeWidth={1.75} />
                            </button>
                          )}
                          <button
                            type="button"
                            className="sidebar__conv-action"
                            aria-label={`New chat in ${repo.name}`}
                            title={`New chat in ${repo.name}`}
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleNewChatInRepo(repo);
                            }}
                          >
                            <Plus size={13} strokeWidth={1.75} />
                          </button>
                          <button
                            type="button"
                            className="sidebar__conv-action sidebar__conv-action--danger"
                            aria-label={`Delete ${repo.name}`}
                            title={`Delete ${repo.name}`}
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleDeleteRepository(repo);
                            }}
                          >
                            <Trash2 size={13} strokeWidth={1.75} />
                          </button>
                        </span>
                      </div>
                      {isOpen && (
                        <div className="sidebar__repo-items">
                          {renderSessionGroupItems(`repo:${repo.key}`, repo.sessions)}
                        </div>
                      )}
                    </div>
                  );
                })}

                {groupedByRepo.noRepo.length > 0 && (
                  <div className="sidebar__repo-group">
                    <div className="sidebar__repo-row">
                      <button
                        type="button"
                        className="sidebar__repo-toggle"
                        aria-expanded={expanded["__no_repo__"] !== false}
                        onClick={() =>
                          setExpanded("__no_repo__", expanded["__no_repo__"] === false)
                        }
                      >
                        <Home size={14} strokeWidth={1.75} className="sidebar__repo-icon" />
                        <span className="sidebar__repo-name">No Repo</span>
                      </button>
                      <span className="sidebar__repo-actions">
                        <button
                          type="button"
                          className="sidebar__conv-action sidebar__conv-action--danger"
                          aria-label="Clear No Repo history"
                          title="Clear No Repo history"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            setPendingClearNoRepo(true);
                          }}
                        >
                          <Trash2 size={13} strokeWidth={1.75} />
                        </button>
                      </span>
                    </div>
                    {expanded["__no_repo__"] !== false && (
                      <div className="sidebar__repo-items">
                        {renderSessionGroupItems("no_repo", groupedByRepo.noRepo)}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}

            {prefs.grouping === "date" &&
              groupedByDate.map((bucket) => (
                <div key={bucket.label} className="sidebar__repo-group">
                  <div className="sidebar__repo-row">
                    <span className="sidebar__repo-toggle sidebar__repo-toggle--static">
                      <span className="sidebar__repo-name">{bucket.label}</span>
                    </span>
                  </div>
                  <div className="sidebar__repo-items">
                    {renderSessionGroupItems(`date:${bucket.label}`, bucket.sessions)}
                  </div>
                </div>
              ))}

            {prefs.grouping === "none" && renderSessionGroupItems("none", filteredSessions)}
          </div>
        </div>
      </div>

      <span
        ref={contextAnchorRef}
        aria-hidden="true"
        style={{
          position: "fixed",
          left: contextMenu?.x ?? -9999,
          top: contextMenu?.y ?? -9999,
          width: 1,
          height: 1,
          pointerEvents: "none",
        }}
      />
      <DropdownMenu
        key={contextMenu ? `ctx-${contextMenu.x}-${contextMenu.y}` : "ctx-closed"}
        open={Boolean(contextMenu)}
        anchorRef={contextAnchorRef}
        onClose={() => setContextMenu(null)}
        preferredPosition="below"
        align="left"
        role="menu"
        ariaLabel="Session actions"
        className="sidebar-filter-menu"
      >
        {contextMenu && (
          <>
            <button
              type="button"
              className="app-dropdown__item"
              onClick={() => {
                const target = contextMenu.session;
                setContextMenu(null);
                void handleTogglePin(target);
              }}
            >
              {contextMenu.session.pinned ? <PinOff size={14} /> : <Pin size={14} />}
              <span className="app-dropdown__item-label">
                {contextMenu.session.pinned ? "Unpin" : "Pin"}
              </span>
            </button>
            <button
              type="button"
              className="app-dropdown__item"
              onClick={() => {
                const sid = contextMenu.session.sessionId;
                setContextMenu(null);
                setRenamingSessionId(sid);
              }}
            >
              <Pencil size={14} />
              <span className="app-dropdown__item-label">Rename</span>
            </button>
            <button
              type="button"
              className="app-dropdown__item"
              onClick={() => {
                const target = contextMenu.session;
                setContextMenu(null);
                handleToggleUnread(target);
              }}
            >
              {readIds.has(contextMenu.session.sessionId) ? <BellOff size={14} /> : <Bell size={14} />}
              <span className="app-dropdown__item-label">
                {readIds.has(contextMenu.session.sessionId) ? "Mark as Unread" : "Mark as Read"}
              </span>
            </button>

            <DropdownMenuDivider />

            <button
              type="button"
              className="app-dropdown__item"
              onClick={() => {
                const target = contextMenu.session;
                setContextMenu(null);
                void handleForkSession(target);
              }}
            >
              <GitFork size={14} />
              <span className="app-dropdown__item-label">Fork</span>
            </button>

            <FilterSubmenuRow
              label="Move to"
              icon={<ArrowRightLeft size={14} />}
              open={contextMenu.submenu === "move"}
              onOpen={() => setContextMenu((prev) => (prev ? { ...prev, submenu: "move" } : null))}
            >
              {groupedByRepo.repos
                .filter((repo) => Boolean(repo.cwd))
                .map((repo) => (
                  <button
                    key={repo.key}
                    type="button"
                    className="app-dropdown__item"
                    onClick={() => {
                      const target = contextMenu.session;
                      setContextMenu(null);
                      void handleMoveToRepo(target, repo.cwd);
                    }}
                  >
                    <Folder size={13} />
                    <span className="app-dropdown__item-label">{repo.name}</span>
                    {normalizeWorkspacePath(contextMenu.session.cwd ?? "") === normalizeWorkspacePath(repo.cwd) && <Check size={13} />}
                  </button>
                ))}
            </FilterSubmenuRow>

            <FilterSubmenuRow
              label="Copy"
              icon={<Copy size={14} />}
              open={contextMenu.submenu === "copy"}
              onOpen={() => setContextMenu((prev) => (prev ? { ...prev, submenu: "copy" } : null))}
            >
              <button
                type="button"
                className="app-dropdown__item"
                onClick={() => {
                  void navigator.clipboard?.writeText(contextMenu.session.title || "Untitled Session");
                  setContextMenu(null);
                }}
              >
                <span className="app-dropdown__item-label">Copy Title</span>
              </button>
              <button
                type="button"
                className="app-dropdown__item"
                onClick={() => {
                  void navigator.clipboard?.writeText(contextMenu.session.sessionId);
                  setContextMenu(null);
                }}
              >
                <span className="app-dropdown__item-label">Copy Session ID</span>
              </button>
              {contextMenu.session.cwd && (
                <button
                  type="button"
                  className="app-dropdown__item"
                  onClick={() => {
                    void navigator.clipboard?.writeText(contextMenu.session.cwd);
                    setContextMenu(null);
                  }}
                >
                  <span className="app-dropdown__item-label">Copy Path</span>
                </button>
              )}
            </FilterSubmenuRow>

            <DropdownMenuDivider />

            <button
              type="button"
              className="app-dropdown__item"
              onClick={() => {
                const target = contextMenu.session;
                setContextMenu(null);
                void handleToggleArchive(target);
              }}
            >
              {contextMenu.session.archived ? <ArchiveRestore size={14} /> : <Archive size={14} />}
              <span className="app-dropdown__item-label">
                {contextMenu.session.archived ? "Unarchive" : "Archive"}
              </span>
            </button>
            <button
              type="button"
              className="app-dropdown__item"
              onClick={() => {
                const target = contextMenu.session;
                setContextMenu(null);
                void handleArchiveAllBelow(target);
              }}
            >
              <Archive size={14} />
              <span className="app-dropdown__item-label">Archive All Below</span>
            </button>
            <button
              type="button"
              className="app-dropdown__item"
              onClick={() => {
                const target = contextMenu.session;
                setContextMenu(null);
                void handleDeleteSession(target);
              }}
            >
              <Trash2 size={14} />
              <span className="app-dropdown__item-label">Delete</span>
            </button>
          </>
        )}
      </DropdownMenu>

      <span
        ref={repoContextAnchorRef}
        aria-hidden="true"
        style={{
          position: "fixed",
          left: repoContextMenu?.x ?? -9999,
          top: repoContextMenu?.y ?? -9999,
          width: 1,
          height: 1,
          pointerEvents: "none",
        }}
      />
      <DropdownMenu
        key={repoContextMenu ? `repo-ctx-${repoContextMenu.x}-${repoContextMenu.y}` : "repo-ctx-closed"}
        open={Boolean(repoContextMenu)}
        anchorRef={repoContextAnchorRef}
        onClose={() => setRepoContextMenu(null)}
        preferredPosition="below"
        align="left"
        role="menu"
        ariaLabel="Repository actions"
        className="sidebar-filter-menu"
      >
        {repoContextMenu && (
          <>
            {repoContextMenu.repo.projectId && onOpenProject && (
              <>
                <button
                  type="button"
                  className="app-dropdown__item"
                  onClick={() => {
                    const projectId = repoContextMenu.repo.projectId!;
                    setRepoContextMenu(null);
                    onOpenProject(projectId);
                  }}
                >
                  <ExternalLink size={14} />
                  <span className="app-dropdown__item-label">Open Project</span>
                </button>
                <DropdownMenuDivider />
              </>
            )}
            <button
              type="button"
              className="app-dropdown__item"
              onClick={() => {
                const target = repoContextMenu.repo;
                setRepoContextMenu(null);
                setRepoTitleDraft(target.name);
                setRenamingRepoKey(target.key);
              }}
            >
              <Pencil size={14} />
              <span className="app-dropdown__item-label">
                {repoContextMenu.repo.kind === "project" ? "Rename Project" : "Edit Workspace"}
              </span>
            </button>
            <DropdownMenuDivider />
            <button
              type="button"
              className="app-dropdown__item"
              onClick={() => {
                const target = repoContextMenu.repo;
                setRepoContextMenu(null);
                const next = new Set(readIds);
                for (const s of target.sessions) next.add(s.sessionId);
                saveReadIds(next);
                setReadIds(next);
              }}
            >
              <Bell size={14} />
              <span className="app-dropdown__item-label">Mark All as Read</span>
            </button>
            <button
              type="button"
              className="app-dropdown__item"
              onClick={() => {
                const sessionsToArchive = repoContextMenu.repo.sessions.filter((s) => !s.archived);
                setRepoContextMenu(null);
                void (async () => {
                  for (const s of sessionsToArchive) {
                    upsert({ sessionId: s.sessionId, archived: true });
                    await ninsorAgentSetSessionArchived(s.sessionId, true).catch(() => {});
                  }
                })();
              }}
            >
              <Archive size={14} />
              <span className="app-dropdown__item-label">Archive All</span>
            </button>
            <DropdownMenuDivider />
            <button
              type="button"
              className="app-dropdown__item"
              onClick={() => {
                const target = repoContextMenu.repo;
                setRepoContextMenu(null);
                void handleDeleteRepository(target);
              }}
            >
              <Trash2 size={14} />
              <span className="app-dropdown__item-label">Remove from Sidebar</span>
            </button>
          </>
        )}
      </DropdownMenu>

      <GlobalWarningDialog
        open={Boolean(pendingDeleteRepo)}
        tone="danger"
        title={pendingDeleteRepo ? `Remove "${pendingDeleteRepo.name}"?` : "Remove workspace?"}
        description="This will permanently remove this workspace group and all chats inside it from the sidebar and disk."
        confirmLabel="Remove"
        cancelLabel="Cancel"
        busy={deletingRepo}
        onConfirm={() => void confirmDeleteRepository()}
        onCancel={() => {
          if (!deletingRepo) setPendingDeleteRepo(null);
        }}
      />
      <GlobalWarningDialog
        open={pendingClearNoRepo}
        tone="danger"
        title="Clear No Repo history?"
        description="This will permanently delete all standalone chats under No Repo from the sidebar and disk."
        confirmLabel="Clear All"
        cancelLabel="Cancel"
        busy={clearingNoRepo}
        onConfirm={() => {
          if (clearingNoRepo) return;
          setClearingNoRepo(true);
          const targets = [...groupedByRepo.noRepo];
          void Promise.allSettled(targets.map((s) => handleDeleteSession(s)))
            .finally(() => {
              setClearingNoRepo(false);
              setPendingClearNoRepo(false);
            });
        }}
        onCancel={() => {
          if (!clearingNoRepo) setPendingClearNoRepo(false);
        }}
      />
    </aside>
  );
}

function FilterSubmenuRow({
  label,
  icon,
  value,
  open,
  onOpen,
  children,
}: {
  label: string;
  icon?: ReactNode;
  value?: string;
  open: boolean;
  onOpen: () => void;
  children: ReactNode;
}) {
  return (
    <div className="sidebar-filter-submenu-wrap" onMouseEnter={onOpen}>
      <button
        type="button"
        className={"app-dropdown__item" + (open ? " app-dropdown__item--active" : "")}
        onClick={onOpen}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        {icon}
        <span className="app-dropdown__item-label">{label}</span>
        {value && <span className="sidebar-filter-menu__value">{value}</span>}
        <ChevronRight size={13} strokeWidth={1.75} className="sidebar-filter-menu__arrow" />
      </button>
      {open && (
        <div className="sidebar-filter-submenu app-dropdown" role="menu">
          {children}
        </div>
      )}
    </div>
  );
}

export function SidebarHeader({
  onToggleCollapse,
  showActions = true,
}: {
  onToggleCollapse: () => void;
  showActions?: boolean;
}) {
  if (!showActions) return null;

  return (
    <div className="sidebar__logo-row">
      <div className="sidebar__logo-spacer" {...(IS_MACOS ? { "data-app-drag": true } : {})} />
      <SidebarHeaderActions onToggleSidebar={onToggleCollapse} />
    </div>
  );
}

export function SidebarHeaderActions({
  onToggleSidebar,
  sidebarCollapsed = false,
}: {
  onToggleSidebar: () => void;
  sidebarCollapsed?: boolean;
  iconSize?: "sm" | "md" | "lg" | "xl" | number;
}) {
  return (
    <div className="sidebar__header-actions">
      <button
        className="sidebar__icon-btn"
        aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
        title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
        onClick={onToggleSidebar}
      >
        <span
          className={
            sidebarCollapsed
              ? "codicon codicon-layout-sidebar-left-off"
              : "codicon codicon-layout-sidebar-left"
          }
          aria-hidden="true"
        />
      </button>
    </div>
  );
}
