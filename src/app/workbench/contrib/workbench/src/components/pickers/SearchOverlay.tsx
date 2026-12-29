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
import { CalendarDays, Clock, FileText, FolderKanban, Inbox, ListTodo, Terminal } from "lucide-react";
import { Command } from "cmdk";
import { ModalShell } from "@app/dialogs";
import { SkeletonShapeBlock } from "@app/primitives";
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
    <ModalShell
      open={open}
      onClose={onClose}
      size="md"
      ariaLabel="Global Search"
      className="wb-quick-input"
    >
      <Command data-testid="conversation-search-quick-input" shouldFilter={false} loop label="Global Search">
        <div className="wb-quick-input__header">
          <Command.Input
            ref={inputRef}
            className="wb-quick-input__box"
            placeholder={
              (pluginCommands?.length ?? 0) > 0
                ? "Search conversations, workspace, or type / to run a command"
                : "Search conversations, tasks, projects, or knowledge base"
            }
            value={query}
            onValueChange={setQuery}
            aria-label="Global Search"
            autoFocus
          />
        </div>

        <div className="wb-quick-input__scopes" role="group" aria-label={t("searchOverlay.scopesLabel")}>
          {SEARCH_SCOPES.map((candidate) => (
            <button
              key={candidate.id}
              type="button"
              className={
                "wb-quick-input__scope" +
                (scope === candidate.id ? " wb-quick-input__scope--active" : "")
              }
              aria-pressed={scope === candidate.id}
              onClick={() => setScope(candidate.id)}
            >
              {candidate.label}
            </button>
          ))}
        </div>

        <div className="wb-quick-input__message">
          {searching && !hasAnyResults ? (
            <div role="status" aria-busy="true" aria-label="Searching">
              <SkeletonShapeBlock shape="list-item" count={4} />
            </div>
          ) : (
            "Press 'Enter' to open selected result or 'Escape' to cancel"
          )}
        </div>

        {(hasAnyResults || query.trim().length > 0) && (
          <Command.List id="conversation-search-results" className="wb-quick-input__list" label="Search results">
            {visibleCommands.length > 0 && (
              <Command.Group heading={`Plugin Commands (${visibleCommands.length})`}>
                {visibleCommands.map((command) => (
                  <Command.Item
                    key={command.id}
                    value={`command:${command.id}:${pluginCommandLabel(command)}`}
                    className="wb-quick-input__row"
                    onSelect={() => executeCommand(command)}
                  >
                    <span className="wb-quick-input__row-lead">
                      <Terminal size={14} strokeWidth={1.75} className="wb-quick-input__row-icon" />
                      <span className="wb-quick-input__row-title">{pluginCommandLabel(command)}</span>
                    </span>
                    <span className="wb-quick-input__row-detail">Command</span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {localMatches.length > 0 && (
              <Command.Group heading={`Local Conversations (${localMatches.length})`}>
                {localMatches.slice(0, 30).map((s) => (
                  <Command.Item
                    key={s.sessionId}
                    value={`local:${s.sessionId}:${s.title}`}
                    className="wb-quick-input__row"
                    onSelect={() => {
                      onSelect(s.sessionId, s.cwd);
                      onClose();
                    }}
                  >
                    <span className="wb-quick-input__row-lead">
                      <Clock size={14} strokeWidth={1.75} className="wb-quick-input__row-icon" />
                      <span className="wb-quick-input__row-title">{s.title}</span>
                    </span>
                    {s.cwd ? <span className="wb-quick-input__row-detail">{s.cwd}</span> : null}
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {remoteOnly.length > 0 && (
              <Command.Group heading={t("searchOverlay.remoteResults", { count: remoteOnly.length })}>
                {remoteOnly.map((h) => (
                  <Command.Item
                    key={h.sessionId}
                    value={`remote:${h.sessionId}:${h.title}`}
                    className="wb-quick-input__row"
                    onSelect={() => {
                      onSelect(h.sessionId, h.cwd);
                      onClose();
                    }}
                  >
                    <span className="wb-quick-input__row-lead">
                      <FileText size={14} strokeWidth={1.75} className="wb-quick-input__row-icon" />
                      <span className="wb-quick-input__row-body">
                        <span className="wb-quick-input__row-title">
                          {h.title || h.sessionId.slice(0, 8)}
                        </span>
                        {h.snippet ? (
                          <span className="wb-quick-input__row-snippet">{h.snippet}</span>
                        ) : null}
                      </span>
                    </span>
                    {h.cwd ? <span className="wb-quick-input__row-detail">{h.cwd}</span> : null}
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {taskHits.length > 0 && (
              <Command.Group heading={`Current Session Tasks (${taskHits.length})`}>
                {taskHits.map((task) => (
                  <Command.Item
                    key={task.id}
                    value={`task:${task.id}:${task.content}`}
                    className="wb-quick-input__row"
                    onSelect={() => {
                      if (currentSessionId) onSelect(currentSessionId);
                      onClose();
                    }}
                  >
                    <span className="wb-quick-input__row-lead">
                      <ListTodo size={14} strokeWidth={1.75} className="wb-quick-input__row-icon" />
                      <span className="wb-quick-input__row-title">{task.content}</span>
                    </span>
                    <span className="wb-quick-input__row-detail">{task.status}</span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {calendarHits.length > 0 && (
              <Command.Group heading={`Calendar (${calendarHits.length})`}>
                {calendarHits.map((event) => (
                  <Command.Item
                    key={event.id}
                    value={`calendar:${event.id}:${event.title}`}
                    className="wb-quick-input__row"
                    onSelect={() => {
                      onSelectCalendar?.();
                      onClose();
                    }}
                  >
                    <span className="wb-quick-input__row-lead">
                      <CalendarDays size={14} strokeWidth={1.75} className="wb-quick-input__row-icon" />
                      <span className="wb-quick-input__row-title">{event.title}</span>
                    </span>
                    <span className="wb-quick-input__row-detail">
                      {formatEventDate(event.start)} · {event.location || event.roomId}
                    </span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {projectHits.length > 0 && (
              <Command.Group heading={t("searchOverlay.projectsAndAssets", { count: projectHits.length })}>
                {projectHits.map((project) => (
                  <Command.Item
                    key={project.id}
                    value={`project:${project.id}:${project.name}`}
                    className="wb-quick-input__row"
                    onSelect={() => {
                      onSelectProject?.(project.id);
                      onClose();
                    }}
                  >
                    <span className="wb-quick-input__row-lead">
                      <FolderKanban size={14} strokeWidth={1.75} className="wb-quick-input__row-icon" />
                      <span className="wb-quick-input__row-title">{project.name}</span>
                    </span>
                    <span className="wb-quick-input__row-detail">
                      {project.assets.length} assets · {project.tasks.length} tasks
                    </span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {inboxHits.length > 0 && (
              <Command.Group heading={`Assistant Inbox (${inboxHits.length})`}>
                {inboxHits.map((item) => (
                  <Command.Item
                    key={item.id}
                    value={`inbox:${item.id}:${item.title}`}
                    className="wb-quick-input__row"
                    onSelect={() => onClose()}
                  >
                    <span className="wb-quick-input__row-lead">
                      <Inbox size={14} strokeWidth={1.75} className="wb-quick-input__row-icon" />
                      <span className="wb-quick-input__row-body">
                        <span className="wb-quick-input__row-title">{item.title}</span>
                        {item.summary ? (
                          <span className="wb-quick-input__row-snippet">{item.summary}</span>
                        ) : null}
                      </span>
                    </span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {knowledgeHits.length > 0 && (
              <Command.Group heading={`Knowledge Base Documents (${knowledgeHits.length})`}>
                {knowledgeHits.map((entry) => (
                  <Command.Item
                    key={`${entry.source ?? "kb"}:${entry.id}`}
                    value={`kb:${entry.id}:${entry.title}`}
                    className="wb-quick-input__row"
                    onSelect={() => {
                      onSelectKnowledge?.(entry.id, entry.url);
                      onClose();
                    }}
                  >
                    <span className="wb-quick-input__row-lead">
                      <FileText size={14} strokeWidth={1.75} className="wb-quick-input__row-icon" />
                      <span className="wb-quick-input__row-body">
                        <span className="wb-quick-input__row-title">{entry.title}</span>
                        <span className="wb-quick-input__row-snippet">
                          {entry.snippet || entry.source || "Knowledge Base"}
                        </span>
                      </span>
                    </span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {!searching && !hasAnyResults && query.trim().length > 0 && (
              <Command.Empty className="wb-quick-input__empty">
                No matching workspace content found
              </Command.Empty>
            )}
          </Command.List>
        )}
      </Command>
    </ModalShell>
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
