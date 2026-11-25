import { memo, useState, useCallback, useRef, useEffect, useMemo } from "react";
import { useSessionsStore } from "@/stores/sessions-store";
import { useSessionStore } from "@/stores/session-store";
import { IS_MACOS } from "@/lib/platform/platform";
import { Skeleton } from "@ninide/ui-primitives";
import type { SessionSummary } from "@ninide/shared-types";
import {
  NewChatIcon,
  SidebarToggleIcon,
  ChevronDownIcon,
  WbExpertNavIcon,
  WbAutomationNavIcon,
  WbSettingsIcon,
} from "@ninide/ui-primitives/icons";
import { EXPERTS_ROUTE_LABEL } from "@/lib/navigation/placeholder-routes";
import { APP_BRAND_NAME } from "@/lib/platform/app-version";
import { useRendererSlot } from "@/lib/runtime/renderer-plugin-runtime";
import { RendererSlotView } from "@ninide/ui-workbench";
import { SessionRowWithSubagents } from "./SubagentIndicator";

 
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

 
function relativeTime(iso: string): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const sec = Math.floor((Date.now() - t) / 1000);
  if (sec < 60) return "Just now";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  if (day === 1) return "Yesterday";
  if (day < 7) return `${day}d ago`;
  const d = new Date(t);
  return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
}

export type SidebarNavigate = (label: string, options?: { tab?: string }) => void;

 


type SessionRowProps = {
  session: SessionSummary;
  isCurrent: boolean;
  isStreaming?: boolean;
  onSelect: (sessionId: string, cwd?: string) => void;
};

export const SessionRow = memo(function SessionRow({
  session,
  isCurrent,
  isStreaming,
  onSelect,
}: SessionRowProps) {
  const s = session;
  const title = s.title || "Untitled Session";
  return (
    <div
      className={
        "sidebar__conv" +
        (isCurrent ? " sidebar__conv--active" : "") +
        (isCurrent && isStreaming ? " sidebar__conv--streaming" : "")
      }
      role="button"
      tabIndex={0}
      onClick={() => onSelect(s.sessionId, s.cwd)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(s.sessionId, s.cwd);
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
      {isCurrent && isStreaming && (
        <span className="sidebar__conv-status-dot" aria-label="Generating" />
      )}
      <span className="sidebar__conv-title">{title}</span>
      {s.updatedAt && <span className="sidebar__conv-time">{relativeTime(s.updatedAt)}</span>}
    </div>
  );
});

export function Sidebar({
  onNewSession,
  onSelect,
  onNavigate,
  onOpenSettings,
  onOpenSettingsSection,
  activeNav,
}: {
  onNewSession: () => void;
  onSelect: (sessionId: string, cwd?: string) => void;
  onNavigate: SidebarNavigate;
  onOpenSettings: () => void;
  onOpenSettingsSection?: (section: string) => void;
   
  onToggleCollapse: () => void;
  activeNav: string;
}) {
  const independent = useSessionsStore((state) => state.independent);
  const sessionsLoading = useSessionsStore((state) => state.loading);
  const tasksOpen = useSessionsStore((state) => state.tasksOpen);
  const setTasksOpen = useSessionsStore((state) => state.setTasksOpen);
  const currentSessionId = useSessionsStore((state) => state.currentSessionId);
  const streaming = useSessionStore((state) => state.streaming);
  const visibleConversations = useMemo(() => {
    const seen = new Set<string>();
    return independent.filter((session) => {
      if (seen.has(session.sessionId)) return false;
      seen.add(session.sessionId);
      return true;
    });
  }, [independent]);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const renderConv = (session: SessionSummary) => (
    <SessionRowWithSubagents
      key={session.sessionId}
      session={session}
      isCurrent={session.sessionId === currentSessionId}
      isStreaming={session.sessionId === currentSessionId && streaming}
      onSelect={onSelect}
    />
  );

  return (
    <aside className="sidebar">
      <nav className="sidebar__nav">
        <button
          type="button"
          className={
            "sidebar__nav-item" + (activeNav === "New Chat" ? " sidebar__nav-item--active" : "")
          }
          onClick={onNewSession}
          aria-label="New Chat"
        >
          <NewChatIcon size="md" />
          <span>New Chat</span>
        </button>
        <button
          type="button"
          className={
            "sidebar__nav-item" + (activeNav === EXPERTS_ROUTE_LABEL ? " sidebar__nav-item--active" : "")
          }
          onClick={() => onNavigate(EXPERTS_ROUTE_LABEL)}
        >
          <WbExpertNavIcon size="md" />
          <span>Experts</span>
        </button>
        <button
          type="button"
          className={
            "sidebar__nav-item" + (activeNav === "Automation" ? " sidebar__nav-item--active" : "")
          }
          onClick={() => onNavigate("Automation")}
        >
          <WbAutomationNavIcon size="md" />
          <span>Automations</span>
        </button>
        <button
          type="button"
          className={
            "sidebar__nav-item" + (activeNav === "Customize" ? " sidebar__nav-item--active" : "")
          }
          onClick={() => {
            if (onOpenSettingsSection) onOpenSettingsSection("personalize");
            else onOpenSettings();
          }}
        >
          <WbSettingsIcon size="md" />
          <span>Customize</span>
        </button>
      </nav>

      <div className="sidebar__scroll" ref={scrollRef} data-testid="sidebar-scroll">
        <div
          className="sidebar__scroll-inner"
          data-testid="sidebar-scroll-inner"
        >
          <button
            className="sidebar__section-label"
            aria-expanded={tasksOpen}
            onClick={() => setTasksOpen(!tasksOpen)}
          >
            <span>Projects ({visibleConversations.length})</span>
            <ChevronDownIcon
              size="sm"
              className={"sidebar__chevron" + (tasksOpen ? "" : " sidebar__chevron--collapsed")}
            />
          </button>
          {tasksOpen && (
            <div className="sidebar__group" aria-busy={sessionsLoading && visibleConversations.length === 0}>
              {sessionsLoading && visibleConversations.length === 0 &&
                Array.from({ length: 5 }, (_, index) => (
                  <div key={index} className="sidebar__conv sidebar__conv--loading" aria-hidden="true">
                    <Skeleton width="72%" height={12} />
                  </div>
                ))}
              {!sessionsLoading && visibleConversations.length === 0 && (
                <div className="sidebar__empty">No conversations</div>
              )}
              {visibleConversations.map(renderConv)}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}

export function SidebarHeader({
  onToggleCollapse,
  showActions = true,
}: {
  onToggleCollapse: () => void;
  showActions?: boolean;
}) {
  const pluginBrandMark = useRendererSlot("sidebar.brand.mark");
  const pluginBrandName = useRendererSlot("sidebar.brand.name");

  return (
    <div className="sidebar__logo-row">
      <div className="sidebar__logo-col" {...(IS_MACOS ? { "data-ninide-drag": true } : {})}>
        {pluginBrandMark.map((entry) => (
          <RendererSlotView
            key={String(entry.options.id ?? entry.options.name)}
            entry={entry}
            className="sidebar__logo-mark"
          />
        ))}
        {pluginBrandName.length > 0 ? (
          pluginBrandName.map((entry) => (
            <RendererSlotView
              key={String(entry.options.id ?? entry.options.name)}
              entry={entry}
              className="sidebar__logo"
            />
          ))
        ) : (
          <span className="sidebar__logo">{APP_BRAND_NAME}</span>
        )}
      </div>
      <div className="sidebar__logo-spacer" {...(IS_MACOS ? { "data-ninide-drag": true } : {})} />
      {showActions && <SidebarHeaderActions onToggleSidebar={onToggleCollapse} />}
    </div>
  );
}

export function SidebarHeaderActions({
  onToggleSidebar,
  sidebarCollapsed = false,
}: {
  onToggleSidebar: () => void;
  sidebarCollapsed?: boolean;
}) {
  return (
    <div className="sidebar__header-actions">
      <button
        className="sidebar__icon-btn"
        aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
        title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
        onClick={onToggleSidebar}
      >
        <SidebarToggleIcon size="md" />
      </button>
    </div>
  );
}
