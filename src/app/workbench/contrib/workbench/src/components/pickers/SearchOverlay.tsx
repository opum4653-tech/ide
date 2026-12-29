/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import debounce from "lodash/debounce";
import { format } from "date-fns";
import { Search, X, Clock, FileText, CalendarDays, ListTodo, FolderKanban, Inbox, Terminal } from "lucide-react";
import { Command } from "cmdk";
import { Modal, Skeleton, SkeletonShapeBlock } from "@app/primitives";
import { useLocale } from "@app/locale/client";
import { useSessionsStore } from "@/stores/sessionsStore";
import { calendarList, collaborationSnapshot, sessionSearch, tasksListForSession } from "@app/contract/ninsorAgentClient";
import { useProjectsStore, type ProjectMeta } from "@app/state/projectsStore";
import { searchStoredKnowledge } from "@/lib/files/knowledgeBaseRuntime";
import type { SearchHit, SessionSummary, SessionTask } from "@app/sharedTypes";
import type { CalendarEvent, CollaborationSnapshot } from "@app/contract/ninsorAgentClient";
import type { KbEntry } from "@app/filesKb";
import {
  filterPluginCommands,
  parseSlashQuery,
  pluginCommandLabel,
  runPluginCommand,
  type PluginCommandPayload,
} from "../../controller/pluginCommands";

const SEARCH_SCOPES = [
  { id: "all", label: "All" },
  { id: "sessions", label: "Conversations" },
  { id: "tasks", label: "Tasks" },
  { id: "calendar", label: "Calendar" },
  { id: "knowledge", label: "Knowledge Base" },
] as const;

type SearchScope = (typeof SEARCH_SCOPES)[number]["id"];

export function SearchOverlay({
  open,
  onClose,
  onSelect,
  onSelectProject,
  onSelectAssistant,
  onSelectKnowledge,
  currentSessionId,
  onSelectCalendar,
  pluginCommands,
}: {
  open: boolean;
  onClose: () => void;
  onSelect: (sessionId: string, cwd?: string) => void;
  onSelectProject?: (projectId: string) => void;
  onSelectAssistant?: () => void;
  onSelectKnowledge?: (entryId: string, url?: string) => void;
  currentSessionId?: string | null;
  onSelectCalendar?: () => void;
  pluginCommands?: readonly PluginCommandPayload[];
}) {
  const locale = useLocale();
  const t = useCallback((key: string, params?: Record<string, unknown>) => locale.t(key, params), [locale]);
  const independent = useSessionsStore((s) => s.independent);
  const workspaceSessions = useSessionsStore((s) => s.workspaceSessions);
  const sessions = useMemo<SessionSummary[]>(
    () => [...independent, ...Object.values(workspaceSessions).flat()],
    [independent, workspaceSessions],
  );
  const projects = useProjectsStore((s) => s.projects);
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<SearchScope>("all");
  const [remoteHits, setRemoteHits] = useState<SearchHit[]>([]);
  const [taskHits, setTaskHits] = useState<SessionTask[]>([]);
  const [calendarHits, setCalendarHits] = useState<CalendarEvent[]>([]);
  const [projectHits, setProjectHits] = useState<ProjectMeta[]>([]);
  const [inboxHits, setInboxHits] = useState<CollaborationSnapshot["inbox"]>([]);
  const [knowledgeHits, setKnowledgeHits] = useState<KbEntry[]>([]);
  const [searching, setSearching] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const requestGenerationRef = useRef(0);

  const clearRemoteResults = useCallback(() => {
    setRemoteHits([]);
    setTaskHits([]);
    setCalendarHits([]);
    setProjectHits([]);
    setInboxHits([]);
    setKnowledgeHits([]);
  }, []);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setScope("all");
    clearRemoteResults();
    setSearching(false);
    requestGenerationRef.current += 1;
    const timer = setTimeout(() => inputRef.current?.focus(), 0);
    return () => {
      clearTimeout(timer);
      requestGenerationRef.current += 1;
    };
  }, [open, clearRemoteResults]);

  const runRemoteSearch = useCallback(async (q: string) => {
    const generation = requestGenerationRef.current + 1;
    requestGenerationRef.current = generation;

    if (q.trim().length < 2) {
      clearRemoteResults();
      setSearching(false);
      return;
    }
    setSearching(true);
    try {
      const shouldSearch = (candidate: SearchScope) => scope === "all" || scope === candidate;
      const [sessionResult, taskResult, calendarResult, collaborationResult, knowledgeResult] = await Promise.allSettled([
        shouldSearch("sessions") ? sessionSearch(q.trim(), undefined, 30) : Promise.resolve<SearchHit[]>([]),
        shouldSearch("tasks") && currentSessionId ? tasksListForSession(currentSessionId) : Promise.resolve<SessionTask[]>([]),
        shouldSearch("calendar") ? calendarList() : Promise.resolve<CalendarEvent[]>([]),
        scope === "all" ? collaborationSnapshot() : Promise.resolve<Pick<CollaborationSnapshot, "inbox">>({ inbox: [] }),
        shouldSearch("knowledge") ? searchStoredKnowledge(q.trim()) : Promise.resolve<KbEntry[]>([]),
      ]);
      if (requestGenerationRef.current !== generation) return;

      setRemoteHits(sessionResult.status === "fulfilled" ? sessionResult.value : []);
      setTaskHits(taskResult.status === "fulfilled" ? taskResult.value.filter((task) => searchable(task.content, q)) : []);
      setCalendarHits(calendarResult.status === "fulfilled" ? calendarResult.value.filter((event) => searchable([event.title, event.description, event.location, ...event.attendees].filter(Boolean).join(" "), q)) : []);
      setProjectHits(scope === "all" ? projects.filter((project) => searchable([
        project.name,
        project.instructions,
        ...(project.tags ?? []),
        ...project.plans.flatMap((plan) => [plan.title, ...(plan.tags ?? [])]),
        ...project.tasks.flatMap((task) => [task.title, ...(task.tags ?? [])]),
        ...project.assets.map((asset) => asset.name),
        ...project.dataSources.map((source) => source.label),
      ].filter(Boolean).join(" "), q)).slice(0, 20) : []);
      setInboxHits(scope === "all" && collaborationResult.status === "fulfilled" ? collaborationResult.value.inbox.filter((item) => searchable(`${item.title} ${item.summary}`, q)).slice(0, 20) : []);
      setKnowledgeHits(knowledgeResult.status === "fulfilled" ? knowledgeResult.value.slice(0, 20) : []);
    } catch {
      if (requestGenerationRef.current !== generation) return;
      clearRemoteResults();
    } finally {
      if (requestGenerationRef.current === generation) setSearching(false);
    }
  }, [clearRemoteResults, currentSessionId, projects, scope]);

  const debouncedSearch = useMemo(
    () => debounce((q: string) => void runRemoteSearch(q), 250),
    [runRemoteSearch],
  );

  useEffect(() => {
    if (!open) return;
    debouncedSearch(query);
    return () => {
      debouncedSearch.cancel();
    };
  }, [query, open, debouncedSearch]);

  useEffect(() => {
    if (!open) return;
    clearRemoteResults();
  }, [scope, open, clearRemoteResults]);

  const localMatches: SessionSummary[] = useMemo(() => {
    if (scope !== "all" && scope !== "sessions") return [];
    const q = query.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter((s) => s.title.toLowerCase().includes(q));
  }, [scope, query, sessions]);

  const localIds = useMemo(() => new Set(localMatches.map((s) => s.sessionId)), [localMatches]);
  const remoteOnly = useMemo(() => remoteHits.filter((h) => !localIds.has(h.sessionId)), [remoteHits, localIds]);

  const visibleCommands = useMemo(
    () => filterPluginCommands(pluginCommands ?? [], query),
    [pluginCommands, query],
  );

  const slashArgs = parseSlashQuery(query)?.args ?? "";
  const executeCommand = useCallback(
    (command: PluginCommandPayload) => {
      runPluginCommand(command, slashArgs);
      onClose();
    },
    [slashArgs, onClose],
  );

  const hasAnyResults =
    visibleCommands.length > 0 ||
    localMatches.length > 0 ||
    remoteOnly.length > 0 ||
    taskHits.length > 0 ||
    calendarHits.length > 0 ||
    projectHits.length > 0 ||
    inboxHits.length > 0 ||
    knowledgeHits.length > 0;

  if (!open) return null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      ariaLabel="Global Search"
      backdropClassName="conversation-search-modal__overlay"
      className="conversation-search-modal"
      unstyledBody
    >
      <Command shouldFilter={false} loop label="Global Search">
        <div className="conversation-search-modal__input-wrapper">
          <Search size={16} strokeWidth={1.75} className="conversation-search-modal__icon" />
          <Command.Input
            ref={inputRef}
            className="conversation-search-modal__input"
            placeholder={
              (pluginCommands?.length ?? 0) > 0
                ? "Search conversations / commands, or type / to run plugin command…"
                : "Search conversation title or content…"
            }
            value={query}
            onValueChange={setQuery}
            aria-label="Global Search"
          />
          {searching && (
            <span className="conversation-search-modal__spinner" role="status" aria-label="Searching">
              <Skeleton width={72} height={12} borderRadius={4} />
            </span>
          )}
          <button
            className="conversation-search-modal__close"
            onClick={onClose}
            aria-label={t("searchOverlay.close")}
            type="button"
          >
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>

        <div className="conversation-search-modal__scopes" role="group" aria-label={t("searchOverlay.scopesLabel")}>
          {SEARCH_SCOPES.map((candidate) => (
            <button
              key={candidate.id}
              type="button"
              className={
                "conversation-search-modal__scope" +
                (scope === candidate.id ? " conversation-search-modal__scope--active" : "")
              }
              aria-pressed={scope === candidate.id}
              onClick={() => setScope(candidate.id)}
            >
              {candidate.label}
            </button>
          ))}
        </div>

        <Command.List id="conversation-search-results" className="conversation-search-modal__body" label="Search results">
          {searching && !hasAnyResults && (
            <Command.Loading>
              <div className="conversation-search-modal__loading" role="status" aria-busy="true" aria-label="Searching">
                <SkeletonShapeBlock shape="list-item" count={5} />
              </div>
            </Command.Loading>
          )}

          {visibleCommands.length > 0 && (
            <Command.Group heading={`Plugin Commands (${visibleCommands.length})`} className="conversation-search-modal__group">
              {visibleCommands.map((command) => (
                <Command.Item
                  key={command.id}
                  value={`command:${command.id}:${pluginCommandLabel(command)}`}
                  className="conversation-search-modal__item conversation-search-modal__item--remote"
                  onSelect={() => executeCommand(command)}
                >
                  <Terminal size={14} strokeWidth={1.75} className="conversation-search-modal__item-icon" />
                  <span className="conversation-search-modal__item-title">
                    {pluginCommandLabel(command)}
                  </span>
                </Command.Item>
              ))}
            </Command.Group>
          )}

          {localMatches.length > 0 && (
            <Command.Group heading={`Local Conversations (${localMatches.length})`} className="conversation-search-modal__group">
              {localMatches.slice(0, 30).map((s) => (
                <Command.Item
                  key={s.sessionId}
                  value={`local:${s.sessionId}:${s.title}`}
                  className="conversation-search-modal__item"
                  onSelect={() => {
                    onSelect(s.sessionId, s.cwd);
                    onClose();
                  }}
                >
                  <Clock size={14} strokeWidth={1.75} className="conversation-search-modal__item-icon" />
                  <span className="conversation-search-modal__item-title">{s.title}</span>
                </Command.Item>
              ))}
            </Command.Group>
          )}

          {remoteOnly.length > 0 && (
            <Command.Group heading={t("searchOverlay.remoteResults", { count: remoteOnly.length })} className="conversation-search-modal__group">
              {remoteOnly.map((h) => (
                <Command.Item
                  key={h.sessionId}
                  value={`remote:${h.sessionId}:${h.title}`}
                  className="conversation-search-modal__item conversation-search-modal__item--remote"
                  onSelect={() => {
                    onSelect(h.sessionId, h.cwd);
                    onClose();
                  }}
                >
                  <FileText size={14} strokeWidth={1.75} className="conversation-search-modal__item-icon" />
                  <div className="conversation-search-modal__item-body">
                    <div className="conversation-search-modal__item-title">
                      {h.title || h.sessionId.slice(0, 8)}
                    </div>
                    {h.snippet && (
                      <div className="conversation-search-modal__item-snippet">{h.snippet}</div>
                    )}
                    {h.cwd && (
                      <div className="conversation-search-modal__item-cwd">{h.cwd}</div>
                    )}
                  </div>
                </Command.Item>
              ))}
            </Command.Group>
          )}

          {taskHits.length > 0 && (
            <Command.Group heading={`Current Session Tasks (${taskHits.length})`} className="conversation-search-modal__group">
              {taskHits.map((task) => (
                <Command.Item
                  key={task.id}
                  value={`task:${task.id}:${task.content}`}
                  className="conversation-search-modal__item conversation-search-modal__item--remote"
                  onSelect={() => {
                    if (currentSessionId) onSelect(currentSessionId);
                    onClose();
                  }}
                >
                  <ListTodo size={14} strokeWidth={1.75} className="conversation-search-modal__item-icon" />
                  <div className="conversation-search-modal__item-body">
                    <div className="conversation-search-modal__item-title">{task.content}</div>
                    <div className="conversation-search-modal__item-cwd">Task · {task.status}</div>
                  </div>
                </Command.Item>
              ))}
            </Command.Group>
          )}

          {calendarHits.length > 0 && (
            <Command.Group heading={`Calendar (${calendarHits.length})`} className="conversation-search-modal__group">
              {calendarHits.map((event) => (
                <Command.Item
                  key={event.id}
                  value={`calendar:${event.id}:${event.title}`}
                  className="conversation-search-modal__item conversation-search-modal__item--remote"
                  onSelect={() => {
                    onSelectCalendar?.();
                    onClose();
                  }}
                >
                  <CalendarDays size={14} strokeWidth={1.75} className="conversation-search-modal__item-icon" />
                  <div className="conversation-search-modal__item-body">
                    <div className="conversation-search-modal__item-title">{event.title}</div>
                    <div className="conversation-search-modal__item-snippet">
                      {formatEventDate(event.start)} · {event.location || event.roomId}
                    </div>
                  </div>
                </Command.Item>
              ))}
            </Command.Group>
          )}

          {projectHits.length > 0 && (
            <Command.Group heading={t("searchOverlay.projectsAndAssets", { count: projectHits.length })} className="conversation-search-modal__group">
              {projectHits.map((project) => (
                <Command.Item
                  key={project.id}
                  value={`project:${project.id}:${project.name}`}
                  className="conversation-search-modal__item conversation-search-modal__item--remote"
                  onSelect={() => {
                    onSelectProject?.(project.id);
                    onClose();
                  }}
                >
                  <FolderKanban size={14} strokeWidth={1.75} className="conversation-search-modal__item-icon" />
                  <div className="conversation-search-modal__item-body">
                    <div className="conversation-search-modal__item-title">{project.name}</div>
                    <div className="conversation-search-modal__item-snippet">
                      Project · {project.assets.length} assets · {project.tasks.length} tasks
                      {project.tags?.length ? ` · Tags: ${project.tags.join(", ")}` : ""}
                    </div>
                  </div>
                </Command.Item>
              ))}
            </Command.Group>
          )}

          {inboxHits.length > 0 && (
            <Command.Group heading={`Assistant Inbox (${inboxHits.length})`} className="conversation-search-modal__group">
              {inboxHits.map((item) => (
                <Command.Item
                  key={item.id}
                  value={`inbox:${item.id}:${item.title}`}
                  className="conversation-search-modal__item conversation-search-modal__item--remote"
                  onSelect={() => onClose()}
                >
                  <Inbox size={14} strokeWidth={1.75} className="conversation-search-modal__item-icon" />
                  <div className="conversation-search-modal__item-body">
                    <div className="conversation-search-modal__item-title">{item.title}</div>
                    <div className="conversation-search-modal__item-snippet">{item.summary}</div>
                  </div>
                </Command.Item>
              ))}
            </Command.Group>
          )}

          {knowledgeHits.length > 0 && (
            <Command.Group heading={`Knowledge Base Documents (${knowledgeHits.length})`} className="conversation-search-modal__group">
              {knowledgeHits.map((entry) => (
                <Command.Item
                  key={`${entry.source ?? "kb"}:${entry.id}`}
                  value={`kb:${entry.id}:${entry.title}`}
                  className="conversation-search-modal__item conversation-search-modal__item--remote"
                  onSelect={() => {
                    onSelectKnowledge?.(entry.id, entry.url);
                    onClose();
                  }}
                >
                  <FileText size={14} strokeWidth={1.75} className="conversation-search-modal__item-icon" />
                  <div className="conversation-search-modal__item-body">
                    <div className="conversation-search-modal__item-title">{entry.title}</div>
                    <div className="conversation-search-modal__item-snippet">
                      {entry.snippet || entry.source || "Knowledge Base"}
                    </div>
                  </div>
                </Command.Item>
              ))}
            </Command.Group>
          )}

          {!searching && !hasAnyResults && query.trim().length > 0 && (
            <Command.Empty className="conversation-search-modal__empty">
              No matching workspace content found
            </Command.Empty>
          )}

          {!searching && !hasAnyResults && query.trim().length === 0 && (
            <div className="conversation-search-modal__count">
              Type keywords to search conversations, tasks, calendar, projects, and knowledge base
            </div>
          )}
        </Command.List>
      </Command>
    </Modal>
  );
}

function searchable(value: string, query: string): boolean {
  return value.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
}

function formatEventDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return format(date, "MMM d, HH:mm");
}
