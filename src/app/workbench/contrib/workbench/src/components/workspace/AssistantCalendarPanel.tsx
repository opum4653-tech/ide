/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CalendarDays, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLiveStatusStore } from "@app/state/liveStatusStore";
import { calendarList, type CalendarEvent } from "@app/contract/ninsorAgentClient";
import { assistantFacade } from "@/lib/agent/assistantFacade";
import { RefreshButton, Skeleton, SkeletonShapeBlock } from "@app/primitives";

interface AssistantCalendarPanelProps {
  onToast?: (message: string) => void;
}

function startOfWeek(date: Date): Date {
  const value = new Date(date);
  value.setHours(0, 0, 0, 0);
  const day = value.getDay();
  value.setDate(value.getDate() - (day === 0 ? 6 : day - 1));
  return value;
}

function localDateTimeValue(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function eventDateTimeValue(value: string): string {
  return localDateTimeValue(new Date(value));
}

function displayDate(value: string): string {
  return new Date(value).toLocaleString(undefined, { month: "short", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit" });
}

function sameDay(left: string, right: string): boolean {
  const a = new Date(left);
  const b = new Date(right);
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function overlaps(left: CalendarEvent, right: CalendarEvent): boolean {
  return left.id !== right.id && new Date(left.start).getTime() < new Date(right.end).getTime() && new Date(right.start).getTime() < new Date(left.end).getTime();
}

export function AssistantCalendarPanel({ onToast }: AssistantCalendarPanelProps) {
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()));
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);
  const [title, setTitle] = useState("");
  const [start, setStart] = useState(() => localDateTimeValue(new Date(Date.now() + 60 * 60 * 1000)));
  const [end, setEnd] = useState(() => localDateTimeValue(new Date(Date.now() + 2 * 60 * 60 * 1000)));
  const [roomId, setRoomId] = useState("personal-room");
  const [description, setDescription] = useState("");
  const [allDay, setAllDay] = useState(false);
  const calendarVersion = useLiveStatusStore((s) => s.calendarVersion);
  const weekEnd = useMemo(() => new Date(weekStart.getTime() + 7 * 24 * 60 * 60 * 1000), [weekStart]);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setEvents(await calendarList({ from: weekStart.toISOString(), to: weekEnd.toISOString() }));
    } catch (error) {
      onToast?.(`Could not load calendar events: ${String(error).replace(/^Error:\s*/u, "")}`);
    } finally {
      setLoading(false);
    }
  }, [onToast, weekEnd, weekStart]);

  useEffect(() => { void refresh(); }, [refresh, calendarVersion]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!title.trim() || !start || !end) return;
    try {
      const targetRoom = roomId.trim() || "personal-room";
      const isEditing = Boolean(editingEvent);
      const capability = isEditing ? "calendar:update" : "calendar:create";
      const capabilityInput = isEditing
        ? { id: editingEvent!.id, patch: { title: title.trim(), start: new Date(start).toISOString(), end: new Date(end).toISOString(), allDay, description: description.trim() || undefined } }
        : { title: title.trim(), start: new Date(start).toISOString(), end: new Date(end).toISOString(), roomId: targetRoom, allDay, description: description.trim() || undefined, contextRefs: ["assistant:calendar"] };
      const proposal = await assistantFacade.propose({ mode: "personal", title: `${isEditing ? "Update" : "Create"} calendar event: ${title.trim()}`, objective: `${isEditing ? "Update" : "Create"} the local calendar event "${title.trim()}"`, capability, dataScopes: [`room:${targetRoom}`], artifactTypes: ["other"], contextRefs: [`room:${targetRoom}`], capabilityInput });
      await assistantFacade.createSideEffect({ capability, action: "write:calendar", summary: `${isEditing ? "Update" : "Create"} calendar event: ${title.trim()}`, fingerprint: JSON.stringify(capabilityInput), resourceId: isEditing ? editingEvent!.id : undefined, taskId: proposal.taskId });
      setTitle("");
      setDescription("");
      setShowCreate(false);
      setEditingEvent(null);
      onToast?.("Calendar event submitted for approval. Approve it in the Assistant inbox to continue.");
    } catch (error) {
      onToast?.(`Could not save calendar event: ${String(error).replace(/^Error:\s*/u, "")}`);
    }
  };

  const edit = (item: CalendarEvent) => {
    setEditingEvent(item);
    setTitle(item.title);
    setStart(eventDateTimeValue(item.start));
    setEnd(eventDateTimeValue(item.end));
    setRoomId(item.roomId);
    setDescription(item.description ?? "");
    setAllDay(item.allDay);
    setShowCreate(true);
  };

  const remove = async (item: CalendarEvent) => {
    try {
      const proposal = await assistantFacade.propose({ mode: "personal", title: `Delete calendar event: ${item.title}`, objective: `Delete the local calendar event "${item.title}"`, capability: "calendar:delete", dataScopes: [`room:${item.roomId}`], artifactTypes: ["other"], contextRefs: [`room:${item.roomId}`], capabilityInput: { id: item.id } });
      await assistantFacade.createSideEffect({ capability: "calendar:delete", action: "write:calendar", summary: `Delete calendar event: ${item.title}`, fingerprint: JSON.stringify({ id: item.id }), resourceId: item.id, taskId: proposal.taskId });
      onToast?.("Calendar deletion submitted for approval. Approve it in the Assistant inbox to continue.");
    } catch (error) {
      onToast?.(`Could not delete calendar event: ${String(error).replace(/^Error:\s*/u, "")}`);
    }
  };

  return (
    <div className="assistant-calendar">
      <div className="assistant-calendar__hero">
        <div className="assistant-workspace__hero-icon"><CalendarDays size={24} /></div>
        <div><h2>Personal calendar</h2><p>Local calendar for your personal assistant, scoped by room and context references. Google Calendar and Outlook are not connected.</p></div>
      </div>
      <section className="assistant-calendar__toolbar">
        <div className="assistant-calendar__range"><button type="button" aria-label="Previous week" onClick={() => setWeekStart((value) => new Date(value.getTime() - 7 * 24 * 60 * 60 * 1000))}><ChevronLeft size={16} /></button><strong>{weekStart.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })} – {new Date(weekEnd.getTime() - 1).toLocaleDateString(undefined, { month: "long", day: "numeric" })}</strong><button type="button" aria-label="Next week" onClick={() => setWeekStart((value) => new Date(value.getTime() + 7 * 24 * 60 * 60 * 1000))}><ChevronRight size={16} /></button></div>
        <div className="assistant-calendar__actions"><RefreshButton variant="unstyled" iconSize={14} onRefresh={refresh}>{" "}Refresh</RefreshButton><button type="button" className="assistant-calendar__primary" onClick={() => setShowCreate((value) => !value)}><Plus size={14} />Create local event</button></div>
      </section>
      {showCreate && <form className="assistant-calendar__form" onSubmit={(event) => void submit(event)}><strong>{editingEvent ? "Edit local event" : "Create local event"}</strong><input aria-label="Event title" placeholder="Event title" value={title} onChange={(event) => setTitle(event.target.value)} required /><div className="assistant-calendar__form-grid"><label>Start<input aria-label="Start time" type="datetime-local" value={start} onChange={(event) => setStart(event.target.value)} required /></label><label>End<input aria-label="End time" type="datetime-local" value={end} onChange={(event) => setEnd(event.target.value)} required /></label><label>Room<input aria-label="Event room" value={roomId} onChange={(event) => setRoomId(event.target.value)} disabled={Boolean(editingEvent)} /></label></div><textarea aria-label="Event description" placeholder="Description (optional)" value={description} onChange={(event) => setDescription(event.target.value)} /><label className="assistant-calendar__checkbox"><input type="checkbox" checked={allDay} onChange={(event) => setAllDay(event.target.checked)} />All-day event</label><div className="assistant-calendar__form-actions"><button type="button" onClick={() => { setShowCreate(false); setEditingEvent(null); }}>Cancel</button><button type="submit" className="assistant-calendar__primary">Submit for approval</button></div></form>}
      <section className="assistant-calendar__scope"><strong>Local-first</strong><span>Room: personal-room or project-* · External sync: not configured · Created manually</span></section>
      <section className="assistant-calendar__list"><div className="assistant-workspace__projection-header"><h3>This week</h3><span>{loading ? <Skeleton inline width={72} /> : `${events.length} events`}</span></div>{loading && events.length === 0 ? <SkeletonShapeBlock shape="entry-list" count={4} /> : events.length === 0 ? <p className="assistant-workspace__projection-empty">No events this week. Create a local event that your assistant can read within its authorized scope.</p> : <div className="assistant-workspace__projection-list">{events.map((item) => { const conflict = events.some((other) => overlaps(item, other)); return <article key={item.id} className="assistant-workspace__projection-item"><div><strong>{item.title}</strong><p>{sameDay(item.start, item.end) ? `${displayDate(item.start)} – ${new Date(item.end).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}` : `${displayDate(item.start)} – ${displayDate(item.end)}`}</p><p>{item.roomId} · {item.contextRefs.join(", ") || "No context reference"}{item.description ? ` · ${item.description}` : ""}</p></div><span className="assistant-calendar__event-meta"><em className={`assistant-calendar__status assistant-calendar__status--${item.status}`}>{item.status}</em>{conflict && <em className="assistant-calendar__conflict">Conflict</em>}<button type="button" onClick={() => edit(item)}>Edit</button><button type="button" onClick={() => void remove(item)}>Delete</button></span></article>; })}</div>}</section>
    </div>
  );
}
