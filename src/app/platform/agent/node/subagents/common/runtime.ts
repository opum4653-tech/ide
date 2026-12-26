/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";

import { SessionManager, createAgentSession } from "@earendil-works/pi-coding-agent";

import { ninsorAgentHome as _piHome, defaultAgentWorkspaceDir } from "../../host/core/hostPaths";
import type { AgentHostState, HostJobRecord, NinsorAgentPromptContentPart } from "../../host/core/stateShape";
import { createDefaultAgentHostState } from "../../host/core/defaultState";
import { paginateHistoryEntries } from "../../../../../code/electronMain/host/sessions/pagination";
import type { HarnessJobView, HarnessSubagentEntry, SubagentHostRuntimeView } from "./types";

let state: AgentHostState = createDefaultAgentHostState();
let ninsorAgentHome: () => string = _piHome;
let emitPluginEvent: (type: string, payload: unknown) => void = () => undefined;
let emitRendererEvent: (channel: string, payload: unknown) => void = () => undefined;
let ensureContinuableSubagent: (
  parentSessionId: string,
  childSessionId: string,
) => Promise<unknown> = async () => undefined;
let listAllNinsorSessions: <T = unknown>() => any = async () => [];

export function installSubagentRuntime(deps: {
  state: AgentHostState;
  ninsorAgentHome: () => string;
  emitPluginEvent: (type: string, payload: unknown) => void;
  emitRendererEvent: (channel: string, payload: unknown) => void;
  ensureContinuableSubagent: (
    parentSessionId: string,
    childSessionId: string,
  ) => Promise<unknown>;
  listAllNinsorSessions: <T = unknown>() => any;
}): void {
  if (deps.state) state = deps.state;
  if (deps.ninsorAgentHome) ninsorAgentHome = deps.ninsorAgentHome;
  if (deps.emitPluginEvent) emitPluginEvent = deps.emitPluginEvent;
  if (deps.emitRendererEvent) emitRendererEvent = deps.emitRendererEvent;
  if (deps.ensureContinuableSubagent) ensureContinuableSubagent = deps.ensureContinuableSubagent;
  listAllNinsorSessions = deps.listAllNinsorSessions as any;
}
type SessionEventRecord = any;

export type { HarnessSubagentEntry, HarnessJobView, HostJobRecord, SubagentHostRuntimeView };

function listRunningTasks() {
  return [...state.runningTasks.values()].map(({ id, kind, description, status, sessionId }) => ({
    id,
    kind,
    description,
    status,
    sessionId,
  }));
}

function subagentEvents(parentSessionId?: string): SessionEventRecord[] {
  return (state.sessionEventLog?.snapshot() ?? []).filter((event) => {
    if (event.type !== "subagent/start" && event.type !== "subagent/end") return false;
    const payload = event.payload && typeof event.payload === "object" ? (event.payload as Record<string, unknown>) : {};
    return parentSessionId === undefined || payload.parentSessionId === parentSessionId;
  });
}

async function listSubagentChildren(parentSessionId: string): Promise<HarnessSubagentEntry[]> {
  const byId = new Map<string, HarnessSubagentEntry>();
  for (const event of subagentEvents(parentSessionId)) {
    const payload = event.payload && typeof event.payload === "object" ? (event.payload as Record<string, unknown>) : {};
    const id = typeof payload.id === "string" ? payload.id : typeof payload.agentId === "string" ? payload.agentId : undefined;
    if (!id) continue;
    const previous = byId.get(id);
    const ended = event.type === "subagent/end";
    byId.set(id, {
      kind: "child",
      id,
      mode: "one-shot",
      activity: ended ? "inactive" : "running",
      ...(typeof payload.role === "string" ? { label: payload.role } : previous?.label ? { label: previous.label } : {}),
      hasChildren: false,
    });
  }
  for (const child of state.continuableSubagents.values()) {
    if (child.parentSessionId !== parentSessionId) continue;
    byId.set(child.id, {
      kind: "child",
      id: child.id,
      mode: child.mode,
      activity: child.session.isStreaming ? "running" : "inactive",
      label: child.role,
      hasChildren: false,
    });
  }
  try {
    const sessions = await listAllNinsorSessions();
    const parent = sessions.find((session: any) => session.id === parentSessionId);
    if (parent) {
      for (const session of sessions as any[]) {
        if (session.parentSessionPath !== parent.path || byId.has(session.id)) continue;
        let mode: "one-shot" | "continuable" = "one-shot";
        let label = session.name;
        try {
          const entries = SessionManager.open(session.path).getEntries();
          const marker = entries.find((entry) => entry.type === "custom" && (entry as { customType?: unknown }).customType === "app/subagent") as { data?: unknown } | undefined;
          const data = marker?.data && typeof marker.data === "object" ? (marker.data as Record<string, unknown>) : undefined;
          if (data?.mode === "continuable") mode = "continuable";
          if (!label && typeof data?.role === "string") label = data.role;
        } catch {
          // ignore malformed persisted session files
        }
        byId.set(session.id, {
          kind: "child",
          id: session.id,
          mode,
          activity: "inactive",
          ...(label ? { label } : {}),
          hasChildren: sessions.some((candidate: any) => candidate.parentSessionPath === session.path),
        });
      }
    }
  } catch {
    // ignore enumeration error
  }
  return [...byId.values()];
}

function listSessionJobs(sessionId: string): HarnessJobView[] {
  const jobs: HarnessJobView[] = [...state.jobsRegistry.values()]
    .filter((job: any) => job.sessionId === sessionId)
    .map(({ controller, stop, output, error, ...job }: any) => ({ ...job }));
  for (const event of subagentEvents(sessionId)) {
    const payload = event.payload && typeof event.payload === "object" ? (event.payload as Record<string, unknown>) : {};
    const producerJobId = typeof payload.memberId === "string" && state.jobsRegistry.has(payload.memberId)
      ? payload.memberId
      : undefined;
    if (producerJobId) continue;
    const id = typeof payload.runId === "string" ? payload.runId : typeof payload.id === "string" ? payload.id : undefined;
    if (!id) continue;
    const existing = jobs.find((job) => job.id === id);
    if (event.type === "subagent/start") {
      if (!existing) jobs.push({ id, kind: "subagent", label: typeof payload.role === "string" ? payload.role : "Subagent", status: "running", startedAt: Date.parse(event.timestamp) || Date.now() });
    } else if (existing) {
      existing.status = payload.stopReason === "cancelled" ? "killed" : payload.stopReason === "failed" ? "failed" : "completed";
      existing.finishedAt = Date.parse(event.timestamp) || Date.now();
    }
  }
  for (const task of state.runningTasks.values()) {
    if (task.sessionId !== sessionId) continue;
    if (!jobs.some((job) => job.id === task.id)) jobs.push({ id: task.id, kind: task.kind, label: task.description, sessionId, status: task.status === "failed" ? "failed" : task.status === "completed" ? "completed" : "running", startedAt: task.startedAt });
  }
  return jobs;
}

async function subagentHistory(
  parentSessionId: string,
  childSessionId: string,
  mode: "one-shot" | "continuable",
  beforeSeq?: number,
  maxMessages?: number,
): Promise<{ entries: unknown[]; hasMore: boolean }> {
  const child = state.continuableSubagents.get(childSessionId);
  if (child && (child.parentSessionId !== parentSessionId || child.mode !== mode)) throw Object.assign(new Error("subagent address does not match"), { code: "session-not-found" });
  let persistedManager: SessionManager | undefined;
  if (!child) {
    const sessions = await listAllNinsorSessions();
    const session = sessions.find((entry: any) => entry.id === childSessionId);
    const parent = session ? sessions.find((entry: any) => entry.path === session.parentSessionPath) : undefined;
    if (!session || parent?.id !== parentSessionId) throw Object.assign(new Error(`subagent not found: ${childSessionId}`), { code: "lookup-not-found" });
    persistedManager = SessionManager.open(session.path);
    const marker = persistedManager.getEntries().find((entry: any) => entry.type === "custom" && (entry as { customType?: unknown }).customType === "app/subagent") as { data?: unknown } | undefined;
    const data = marker?.data && typeof marker.data === "object" ? (marker.data as Record<string, unknown>) : undefined;
    if (data?.mode !== undefined && data.mode !== mode) throw Object.assign(new Error("subagent mode does not match"), { code: "session-not-found" });
  }
  const query = state.context?.get("sessionQuery") as { listEvents?: (sessionId: string) => Promise<unknown[]> } | undefined;
  if (query?.listEvents) {
    try {
      const entries = await query.listEvents(childSessionId);
      if (entries.length > 0 || child !== undefined) return paginateHistoryEntries(entries as Array<Record<string, unknown>>, beforeSeq, maxMessages);
    } catch {
      // fallback to session manager
    }
  }
  const liveSession = child?.session;
  let entries: unknown[];
  if (liveSession) {
    entries = liveSession.sessionManager.getEntries().map((entry, seq) => ({ ...entry, seq, sequence: seq }));
  } else {
    const manager = persistedManager;
    if (!manager) throw Object.assign(new Error(`subagent not found: ${childSessionId}`), { code: "lookup-not-found" });
    entries = manager.getEntries().map((entry, seq) => ({ ...entry, seq, sequence: seq }));
  }
  return paginateHistoryEntries(entries as Array<Record<string, unknown>>, beforeSeq, maxMessages);
}

export function getSubagentHostRuntime(): SubagentHostRuntimeView {
  return {
    state,
    ninsorAgentHome,
    emitPluginEvent,
    emitRendererEvent,
  };
}

export {
  listRunningTasks,
  listSubagentChildren,
  listSessionJobs,
  subagentHistory,
  promptSubagent,
  interruptSubagent,
  killTask,
  inspirationGenerate,
};

async function promptSubagent(
  parentSessionId: string,
  childSessionId: string,
  content: readonly NinsorAgentPromptContentPart[],
): Promise<{ messageId: string }> {
  const child = await ensureContinuableSubagent(parentSessionId, childSessionId);
  const messageId = randomUUID();
  const parts = content.map((part) => part.type === "text"
    ? { type: "text" as const, text: part.text }
    : { type: "image" as const, data: part.data, mimeType: part.mediaType });
  void (child as any).session.sendUserMessage(parts).then(
    () => emitPluginEvent("subagent/settled", { sessionId: parentSessionId, parentSessionId, childSessionId, messageId, status: "completed" }),
    (error: any) => emitPluginEvent("subagent/settled", { sessionId: parentSessionId, parentSessionId, childSessionId, messageId, status: (child as any).controller.signal.aborted ? "cancelled" : "failed", error: String(error) }),
  );
  emitPluginEvent("subagent/prompt", { sessionId: parentSessionId, parentSessionId, childSessionId, messageId });
  return { messageId };
}

async function interruptSubagent(parentSessionId: string, childSessionId: string): Promise<{ accepted: true }> {
  const child = state.continuableSubagents.get(childSessionId);
  if (child?.parentSessionId === parentSessionId) {
    child.controller.abort();
    await child.session.abort().catch(() => undefined);
    emitPluginEvent("subagent/settled", { sessionId: parentSessionId, parentSessionId, childSessionId, status: "cancelled" });
  }
  return { accepted: true };
}

async function killTask(taskId: string): Promise<void> {
  const task = state.runningTasks.get(taskId);
  if (!task) return;
  state.runningTasks.delete(taskId);
  task.abortController?.abort();
  const job = state.jobsRegistry.get(taskId);
  if (job) {
    job.stop?.();
    job.status = "failed";
    job.error = "Task killed";
    job.finishedAt = Date.now();
    if (job.sessionId) emitPluginEvent("session/jobs", { sessionId: job.sessionId });
  }
  const targetSession = (task.sessionId ? state.resolveSession?.(task.sessionId) : null)
    ?? (task.sessionId && state.session?.sessionId === task.sessionId ? state.session : (!task.sessionId ? state.session : null));
  if (!task.abortController && targetSession) {
    await targetSession.abort().catch(() => undefined);
  }
}

const activeInspirationSessions = new Set<{ dispose: () => Promise<void> | void }>();

export async function disposeAllInspirationSessions(): Promise<void> {
  const list = [...activeInspirationSessions];
  activeInspirationSessions.clear();
  await Promise.allSettled(list.map((s) => s.dispose()));
}

async function inspirationGenerate(category: string, count: number, cwd?: string): Promise<{ sessionId: string; category: string; count: number }> {
  const runtime = state.modelRuntime;
  const model = state.model;
  const sessionId = `inspiration-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const request = `Return a JSON array with exactly ${count} short idea cards for the category "${category}". Each item must have title, summary, takeaway, and prompt. Do not use markdown fences.`;
  if (!runtime || !model) {
    emitPluginEvent("session/error", { sessionId, operation: "inspiration", error: "no model is configured" });
    emitRendererEvent("pi://error", { sessionId, error: "no model is configured" });
    emitRendererEvent("pi://complete", { sessionId, promptId: "", stopReason: "error" });
    return { sessionId, category, count: 0 };
  }
  const { session } = await createAgentSession({
    cwd: cwd ?? state.cwd ?? defaultAgentWorkspaceDir(),
    agentDir: ninsorAgentHome(),
    model,
    modelRuntime: runtime,
    sessionManager: SessionManager.inMemory(),
  });
  activeInspirationSessions.add(session);
  const unsubscribe = session.subscribe((event) => {
    const payload = event as unknown as Record<string, any>;
    if (payload.type === "message_update" && payload.assistantMessageEvent?.type === "text_delta") {
      emitRendererEvent("pi://update", { sessionId, type: "agent_message_chunk", content: [{ type: "text", text: payload.assistantMessageEvent.delta }] });
    }
    if (payload.type === "agent_end" || payload.type === "agent_settled") {
      emitRendererEvent("pi://complete", { sessionId, promptId: "", stopReason: "end_turn" });
    }
  });
  void session
    .prompt(request)
    .catch((error: any) => {
      emitPluginEvent("session/error", { sessionId, operation: "inspiration", error: String(error) });
      emitRendererEvent("pi://error", { sessionId, error: String(error) });
      emitRendererEvent("pi://complete", { sessionId, promptId: "", stopReason: "error" });
    })
    .finally(async () => {
      try { unsubscribe(); } catch { }
      activeInspirationSessions.delete(session);
      await Promise.resolve(session.dispose()).catch(() => {});
    });
  return { sessionId, category, count };
}
