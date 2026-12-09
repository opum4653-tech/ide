/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from ByteDance DeerFlow (`deerflow/agents/task_continuity/state.py`):
 *  Copyright (c) 2025 ByteDance Ltd. and/or its affiliates — MIT License.
 *--------------------------------------------------------------------------------------------*/

import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { ThreadStateStore } from "@app/storage";
import { scrubSecretsFromText } from "../../tools/guard/secretScrubber";
import type { BrainProcessor, ProcessInputStepArgs } from "../processors/processorTypes";

export const MAX_TASK_NOTES = 8;
export const MAX_TASK_NOTE_CHARS = 750;
export const MAX_TASK_NOTE_SOURCES = 4;
export const TASK_NOTES_SLOT_KEY = "brain:task_notes:v1";
export const TASK_NOTES_SCHEMA_VERSION = 1;
const MAX_CACHED_THREADS = 64;

const NOTE_KEY_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,63}$/;
const SOURCE_ID_RE = /^[a-zA-Z0-9._:-]{1,96}$/;

export interface TaskNoteEntry {
  key: string;
  content: string;
  sourceIds: string[];
  updatedAt: number;
}

export interface TaskNotesScope {
  tenantId?: string;
  workspaceScope?: string;
}

interface PersistedTaskNotesDoc {
  version: number;
  tenantId?: string;
  workspaceScope?: string;
  notes: TaskNoteEntry[];
}

export class TaskNotesStore {
  private readonly threads = new Map<string, Map<string, TaskNoteEntry>>();
  private readonly threadScopes = new Map<string, TaskNotesScope>();
  private readonly pendingWrites = new Map<string, Promise<void>>();

  constructor(private readonly threadState?: ThreadStateStore) {}

  private normalizeScope(scope?: TaskNotesScope): TaskNotesScope {
    const tenantId = scope?.tenantId?.trim() || undefined;
    const workspaceScope = scope?.workspaceScope?.trim() || undefined;
    return { tenantId, workspaceScope };
  }

  private scopeMatches(stored: TaskNotesScope | undefined, requested?: TaskNotesScope): boolean {
    if (!requested) return true;
    const req = this.normalizeScope(requested);
    const cur = this.normalizeScope(stored);
    if (req.tenantId && cur.tenantId && cur.tenantId !== req.tenantId) return false;
    if (req.tenantId && !cur.tenantId) return false;
    if (req.workspaceScope && cur.workspaceScope && cur.workspaceScope !== req.workspaceScope) return false;
    return true;
  }

  private hydrateFromStorage(threadId: string, scope?: TaskNotesScope): Map<string, TaskNoteEntry> | null {
    if (!this.threadState) return null;
    try {
      const entry = this.threadState.getState<unknown>(threadId, TASK_NOTES_SLOT_KEY);
      if (!entry || !entry.value || typeof entry.value !== "object") return null;
      const doc = entry.value as Partial<PersistedTaskNotesDoc>;
      if (doc.version !== TASK_NOTES_SCHEMA_VERSION || !Array.isArray(doc.notes)) return null;
      const storedScope: TaskNotesScope = {
        tenantId: typeof doc.tenantId === "string" ? doc.tenantId : undefined,
        workspaceScope: typeof doc.workspaceScope === "string" ? doc.workspaceScope : undefined,
      };
      if (!this.scopeMatches(storedScope, scope)) return null;
      this.threadScopes.set(threadId, storedScope);
      const map = new Map<string, TaskNoteEntry>();
      for (const raw of doc.notes) {
        if (!raw || typeof raw !== "object") continue;
        const r = raw as Partial<TaskNoteEntry>;
        if (typeof r.key !== "string" || !NOTE_KEY_RE.test(r.key)) continue;
        if (typeof r.content !== "string" || !r.content.trim()) continue;
        map.set(r.key, {
          key: r.key,
          content: scrubSecretsFromText(r.content).text.slice(0, MAX_TASK_NOTE_CHARS),
          sourceIds: Array.isArray(r.sourceIds)
            ? r.sourceIds.filter((s): s is string => typeof s === "string" && SOURCE_ID_RE.test(s)).slice(0, MAX_TASK_NOTE_SOURCES)
            : [],
          updatedAt: typeof r.updatedAt === "number" && Number.isFinite(r.updatedAt) ? r.updatedAt : 0,
        });
        if (map.size >= MAX_TASK_NOTES) break;
      }
      this.threads.set(threadId, map);
      this.evictIfNeeded();
      return map;
    } catch {
      return null;
    }
  }

  private evictIfNeeded(): void {
    while (this.threads.size > MAX_CACHED_THREADS) {
      const oldest = this.threads.keys().next().value;
      if (!oldest) break;
      this.threads.delete(oldest);
      this.threadScopes.delete(oldest);
    }
  }

  private schedulePersist(threadId: string): void {
    if (!this.threadState) return;
    const map = this.threads.get(threadId);
    const scope = this.threadScopes.get(threadId);
    const notes = map ? [...map.values()].sort((a, b) => a.updatedAt - b.updatedAt) : [];
    const doc: PersistedTaskNotesDoc = {
      version: TASK_NOTES_SCHEMA_VERSION,
      ...(scope?.tenantId ? { tenantId: scope.tenantId } : {}),
      ...(scope?.workspaceScope ? { workspaceScope: scope.workspaceScope } : {}),
      notes,
    };
    const prev = this.pendingWrites.get(threadId) ?? Promise.resolve();
    const next = prev
      .catch(() => undefined)
      .then(async () => {
        if (!this.threadState) return;
        if (notes.length === 0) {
          await this.threadState.deleteState(threadId, TASK_NOTES_SLOT_KEY);
        } else {
          await this.threadState.setState(threadId, TASK_NOTES_SLOT_KEY, doc);
        }
      })
      .catch(() => undefined);
    this.pendingWrites.set(threadId, next);
  }

  async flush(threadId?: string): Promise<void> {
    if (threadId) {
      await (this.pendingWrites.get(threadId) ?? Promise.resolve());
      return;
    }
    await Promise.all([...this.pendingWrites.values()]);
  }

  getNotes(threadId: string, scope?: TaskNotesScope): TaskNoteEntry[] {
    let map = this.threads.get(threadId);
    if (!map) {
      map = this.hydrateFromStorage(threadId, scope) ?? undefined;
    } else if (!this.scopeMatches(this.threadScopes.get(threadId), scope)) {
      return [];
    }
    if (!map) return [];
    return [...map.values()].sort((a, b) => a.updatedAt - b.updatedAt);
  }

  upsertNote(
    threadId: string,
    key: string,
    content: string,
    sourceIds: readonly string[] = [],
    scope?: TaskNotesScope,
  ): { ok: true; action: "deleted" | "saved"; entry?: TaskNoteEntry } | { ok: false; error: string } {
    if (!NOTE_KEY_RE.test(key)) {
      return { ok: false, error: "invalid_note_key" };
    }
    if (!this.threads.has(threadId)) {
      this.hydrateFromStorage(threadId, scope);
    }
    if (this.threads.has(threadId) && !this.scopeMatches(this.threadScopes.get(threadId), scope)) {
      return { ok: false, error: "scope_mismatch" };
    }
    const existingScope = this.threadScopes.get(threadId);
    if (scope && !existingScope) {
      this.threadScopes.set(threadId, this.normalizeScope(scope));
    }

    const trimmed = scrubSecretsFromText(content).text.trim();
    const map = this.threads.get(threadId) ?? new Map<string, TaskNoteEntry>();
    this.threads.set(threadId, map);
    this.evictIfNeeded();

    if (!trimmed) {
      map.delete(key);
      this.schedulePersist(threadId);
      return { ok: true, action: "deleted" };
    }

    if (trimmed.length > MAX_TASK_NOTE_CHARS) {
      return { ok: false, error: `note_too_long (max ${MAX_TASK_NOTE_CHARS} chars)` };
    }
    if (sourceIds.length > MAX_TASK_NOTE_SOURCES) {
      return { ok: false, error: `too_many_sources (max ${MAX_TASK_NOTE_SOURCES})` };
    }
    for (const id of sourceIds) {
      if (!SOURCE_ID_RE.test(id)) {
        return { ok: false, error: `invalid_source_id: ${id}` };
      }
    }
    if (!map.has(key) && map.size >= MAX_TASK_NOTES) {
      return { ok: false, error: `note_capacity (max ${MAX_TASK_NOTES} keys)` };
    }

    const entry: TaskNoteEntry = {
      key,
      content: trimmed,
      sourceIds: [...sourceIds],
      updatedAt: Date.now(),
    };
    map.set(key, entry);
    this.schedulePersist(threadId);
    return { ok: true, action: "saved", entry };
  }

  clearThread(threadId: string): void {
    this.threads.delete(threadId);
    this.threadScopes.delete(threadId);
    this.schedulePersist(threadId);
  }

  dispose(): void {
    this.threads.clear();
    this.threadScopes.clear();
    this.pendingWrites.clear();
  }

  formatPromptBlock(threadId: string, scope?: TaskNotesScope): string | null {
    const notes = this.getNotes(threadId, scope);
    if (notes.length === 0) return null;
    const lines = notes.map((n) => {
      const refs = n.sourceIds.length > 0 ? ` [sources: ${n.sourceIds.join(", ")}]` : "";
      return `- ${n.key}: ${n.content}${refs}`;
    });
    return `<task_notes>\n${lines.join("\n")}\n</task_notes>`;
  }
}

export function createTaskNotesProcessor(store: TaskNotesStore): BrainProcessor {
  return {
    id: "brain-task-notes",
    name: "Task Continuity Notes",
    processInputStep(args: ProcessInputStepArgs) {
      const block = store.formatPromptBlock(args.threadId, { workspaceScope: args.cwd });
      if (!block) return undefined;
      const alreadyInjected = args.messages.some((m) => {
        const txt = typeof (m as { content?: unknown }).content === "string" ? (m as { content: string }).content : "";
        return txt.includes(block);
      });
      if (alreadyInjected) return undefined;
      const noteMsg: AgentMessage = {
        role: "user",
        content: block,
        timestamp: Date.now(),
      };
      return { messages: [...args.messages, noteMsg] };
    },
  };
}
