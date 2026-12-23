/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";
import { mkdir, readFile, realpath, rename, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { AppService, type Context } from "@app/cordis";
import { agentHome } from "@app/storage";
import { defaultAgentWorkspaceDir } from "../../../../../packages/agents/main/src/core/hostPaths";
import type { AgentHostRuntime, WorkspaceAuthorizationSnapshot } from "./deepseekTypes";
import { SessionQueryError } from "./deepseekQueryHelpers";

export type DeepSeekWorkspaceId = string & { readonly __brand: "WorkspaceId" };

export class WorkspaceUnknownSessionError extends Error {
  readonly code = "session-not-found" as const;

  constructor(readonly sessionId: string) {
    super(`cannot archive session '${sessionId}': live sessions and session persistence hold no such session`);
    this.name = "WorkspaceUnknownSessionError";
  }
}

export class WorkspaceOrderInvalidError extends Error {
  readonly code = "workspace-not-found" as const;

  constructor(readonly workspaceId: DeepSeekWorkspaceId) {
    super(`cannot reorder unknown workspace '${workspaceId}'`);
    this.name = "WorkspaceOrderInvalidError";
  }
}

export class WorkspaceMoveInvalidError extends Error {
  readonly code = "workspace-move-invalid" as const;

  constructor(message: string) {
    super(message);
    this.name = "WorkspaceMoveInvalidError";
  }
}

export class WorkspaceInvalidPathError extends Error {
  readonly code = "workspace-invalid-path" as const;

  constructor(readonly path: string, cause?: unknown) {
    super(`cannot create a workspace at "${path}": ${cause instanceof Error ? cause.message : String(cause ?? "path is not a directory")}`);
    this.name = "WorkspaceInvalidPathError";
  }
}

export class WorkspaceNameConflictError extends Error {
  readonly code = "workspace-name-conflict" as const;

  constructor(readonly workspaceName: string) {
    super(`workspace name '${workspaceName}' is already in use`);
    this.name = "WorkspaceNameConflictError";
  }
}

export class WorkspaceTitleInvalidError extends Error {
  readonly code = "bad-request" as const;

  constructor() {
    super("workspace title must be a non-empty string");
    this.name = "WorkspaceTitleInvalidError";
  }
}

export interface DeepSeekWorkspace {
  readonly id: DeepSeekWorkspaceId;
  readonly path: string;
  readonly title: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly sessionIds: readonly string[];
  setTitle(title: string): Promise<void>;
  attachSession(sessionId: string): Promise<void>;
  insertSessionBefore(sessionId: string, beforeSessionId?: string): Promise<void>;
  detachSession(sessionId: string): Promise<void>;
  status(): Promise<"ok" | "missing-dir">;
}

type WorkspaceRecord = {
  path: string;
  title: string;
  sessionIds: string[];
  createdAt: string;
  updatedAt: string;
};

type WorkspaceDocument = {
  order: string[];
  records: Record<string, WorkspaceRecord>;
  archivedSessionIds: string[];
};

function workspaceStorePath(): string {
  return join(agentHome(), "dsh-workspaces.json");
}

export function workspaceId(value: string): DeepSeekWorkspaceId {
  return value as DeepSeekWorkspaceId;
}

function workspaceTitle(pathValue: string, title?: string): string {
  if (title !== undefined) {
    const normalized = title.trim();
    if (!normalized) throw new WorkspaceTitleInvalidError();
    return normalized;
  }
  const normalized = pathValue.replace(/[\\/]$/u, "");
  const separator = Math.max(normalized.lastIndexOf("/"), normalized.lastIndexOf("\\"));
  const derived = normalized.slice(separator + 1);
  return derived || normalized || pathValue || "/";
}

function dedupeTitle(candidate: string, taken: ReadonlySet<string>): string {
  if (!taken.has(candidate)) return candidate;
  const match = candidate.match(/^(.*?) \((\d+)\)$/u);
  const base = match ? match[1]! : candidate;
  let index = match ? Number(match[2]) + 1 : 2;
  while (taken.has(`${base} (${index})`)) index += 1;
  return `${base} (${index})`;
}

class DeepSeekWorkspaceEntity implements DeepSeekWorkspace {
  constructor(private readonly registry: DeepSeekWorkspaceRegistryService, readonly id: DeepSeekWorkspaceId, private record: WorkspaceRecord) {}

  get path(): string { return this.record.path; }
  get title(): string { return this.record.title; }
  get createdAt(): string { return this.record.createdAt; }
  get updatedAt(): string { return this.record.updatedAt; }
  get sessionIds(): readonly string[] { return [...this.record.sessionIds]; }

  async setTitle(title: string): Promise<void> {
    await this.registry.update(this.id, { ...this.record, title: workspaceTitle(this.path, title) });
  }

  async attachSession(sessionId: string): Promise<void> {
    if (this.record.sessionIds.includes(sessionId)) return;
    const host = this.registry.contextHost();
    const header = await host.readSessionHeader(sessionId);
    if (!header.cwd || (await realpath(header.cwd)) !== this.path) {
      throw new WorkspaceMoveInvalidError(`cannot attach session '${sessionId}' to workspace '${this.path}': its cwd does not match the workspace`);
    }
    await this.registry.update(this.id, { ...this.record, sessionIds: [sessionId, ...this.record.sessionIds] });
  }

  async insertSessionBefore(sessionId: string, beforeSessionId?: string): Promise<void> {
    if (!this.record.sessionIds.includes(sessionId)) {
      await this.attachSession(sessionId);
    }
    if (beforeSessionId !== undefined && !this.record.sessionIds.includes(beforeSessionId)) {
      throw new WorkspaceMoveInvalidError(`cannot move session '${sessionId}' before '${beforeSessionId}' in workspace '${this.path}': the anchor is not accounted`);
    }
    if (beforeSessionId === sessionId) return;
    const remaining = this.record.sessionIds.filter((id) => id !== sessionId);
    const index = beforeSessionId === undefined ? remaining.length : remaining.indexOf(beforeSessionId);
    await this.registry.update(this.id, { ...this.record, sessionIds: [...remaining.slice(0, index), sessionId, ...remaining.slice(index)] });
  }

  async detachSession(sessionId: string): Promise<void> {
    await this.registry.update(this.id, { ...this.record, sessionIds: this.record.sessionIds.filter((id) => id !== sessionId) });
  }

  async status(): Promise<"ok" | "missing-dir"> {
    try {
      return (await stat(this.path)).isDirectory() ? "ok" : "missing-dir";
    } catch {
      return "missing-dir";
    }
  }

  replace(record: WorkspaceRecord): void { this.record = record; }
}

export class DeepSeekWorkspaceRegistryService extends AppService {
  static override provide = "workspaceRegistry";
  private readonly entities = new Map<DeepSeekWorkspaceId, DeepSeekWorkspaceEntity>();
  private document: WorkspaceDocument = { order: [], records: {}, archivedSessionIds: [] };
  private loaded?: Promise<void>;
  private writeTail: Promise<void> = Promise.resolve();
  private revision = 0;

  contextHost(): { readSessionHeader: (sessionId: string) => Promise<{ cwd?: string }> } {
    const host = this.ctx.get("agentHost") as AgentHostRuntime | undefined;
    return {
      readSessionHeader: async (sessionId) => {
        if (host?.readSessionHeader) return host.readSessionHeader(sessionId);
        if (host?.listSessionHeaders) {
          const header = (await host.listSessionHeaders()).find((entry) => entry.id === sessionId);
          if (header) return header;
          throw new WorkspaceMoveInvalidError(`cannot attach unknown session '${sessionId}'`);
        }
        const rows = host?.listAllSessions ? await host.listAllSessions() : [];
        const info = rows.find((entry) => entry && typeof entry === "object" && ((entry as { sessionId?: unknown }).sessionId === sessionId || (entry as { id?: unknown }).id === sessionId)) as { cwd?: string } | undefined;
        if (!info) throw new WorkspaceMoveInvalidError(`cannot attach unknown session '${sessionId}'`);
        return { cwd: info.cwd };
      },
    };
  }

  constructor(ctx: Context) {
    super(ctx, "workspaceRegistry");
    this.loaded = this.load();
  }

  private async load(): Promise<void> {
    try {
      const parsed = JSON.parse(await readFile(workspaceStorePath(), "utf8")) as Partial<WorkspaceDocument>;
      const records = parsed.records && typeof parsed.records === "object" ? parsed.records : {};
      const order = Array.isArray(parsed.order) ? parsed.order.filter((id): id is string => typeof id === "string" && Boolean(records[id])) : Object.keys(records);
      this.document = {
        order,
        records: records as Record<string, WorkspaceRecord>,
        archivedSessionIds: Array.isArray(parsed.archivedSessionIds)
          ? parsed.archivedSessionIds.filter((id): id is string => typeof id === "string")
          : [],
      };
      this.revision = 1;

      const takenTitles = new Set<string>();
      for (const id of order) {
        const stored = this.document.records[id]!;
        const normalizedTitle = typeof stored.title === "string" && stored.title.trim()
          ? stored.title
          : workspaceTitle(stored.path);
        const uniqueTitle = dedupeTitle(normalizedTitle, takenTitles);
        const normalized: WorkspaceRecord = { ...stored, title: uniqueTitle };
        this.document.records[id] = normalized;
        this.entities.set(workspaceId(id), new DeepSeekWorkspaceEntity(this, workspaceId(id), normalized));
        takenTitles.add(uniqueTitle);
      }
      const dirty = Object.entries(this.document.records).some(([id, rec]) => rec.title !== records[id]?.title);
      if (dirty) this.writeTail = this.writeTail.then(() => this.persist());
    } catch {
      this.document = { order: [], records: {}, archivedSessionIds: [] };
    }
  }

  async ready(): Promise<void> { await this.loaded; }

  async authorizeSessionQueryWorkspace(id: string): Promise<WorkspaceAuthorizationSnapshot> {
    await this.ready();
    const entity = this.entities.get(workspaceId(id));
    if (!entity) throw new SessionQueryError("SESSION_QUERY_WORKSPACE_NOT_FOUND", `workspace not found: ${id}`, { workspaceId: id });
    return Object.freeze({ workspaceId: id, revision: this.revision, sessionIds: Object.freeze([...entity.sessionIds]) });
  }

  private async persist(): Promise<void> {
    const value = JSON.stringify(this.document, null, 2) + "\n";
    const filename = workspaceStorePath();
    await mkdir(dirname(filename), { recursive: true });
    const temporary = `${filename}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(temporary, value, { encoding: "utf8", mode: 0o600 });
    await rename(temporary, filename);
  }

  async update(id: DeepSeekWorkspaceId, record: WorkspaceRecord): Promise<void> {
    await this.ready();
    const entity = this.entities.get(id);
    if (!entity) throw new Error(`dsh-workspace: unknown workspace '${id}'`);

    const isAutoDerived = record.title === undefined;
    const takenTitles = new Set<string>();
    for (const other of this.entities.values()) {
      if (other.id !== id) takenTitles.add(other.title);
    }
    let title: string;
    if (isAutoDerived) {
      title = dedupeTitle(workspaceTitle(record.path), takenTitles);
    } else {
      title = workspaceTitle(record.path, record.title);
      if (takenTitles.has(title)) throw new WorkspaceNameConflictError(title);
    }
    const next = { ...record, title, updatedAt: new Date().toISOString() };
    this.document.records[id] = next;
    entity.replace(next);
    this.revision += 1;
    this.writeTail = this.writeTail.then(() => this.persist());
    await this.writeTail;
    this.ctx.emit("workspace/changed", { workspaceId: id, kind: "updated" });
  }

  async create(pathValue: string, title?: string): Promise<DeepSeekWorkspace> {
    await this.ready();
    let canonical: string;
    try {
      canonical = await realpath(pathValue);
      if (!(await stat(canonical)).isDirectory()) throw new Error("path is not a directory");
    } catch (error) {
      throw new WorkspaceInvalidPathError(pathValue, error);
    }
    const existing = [...this.entities.values()].find((entity) => entity.path === canonical);
    if (existing) return existing;
    const id = workspaceId(randomUUID());
    const now = new Date().toISOString();
    const entity = new DeepSeekWorkspaceEntity(this, id, { path: canonical, title: workspaceTitle(canonical, title), sessionIds: [], createdAt: now, updatedAt: now });
    this.entities.set(id, entity);
    this.document.records[id] = { path: entity.path, title: entity.title, sessionIds: [], createdAt: now, updatedAt: now };
    this.document.order = [id, ...this.document.order];
    this.revision += 1;
    this.writeTail = this.writeTail.then(() => this.persist());
    await this.writeTail;
    this.ctx.emit("workspace/changed", { workspaceId: id, kind: "created" });
    return entity;
  }

  get(id: DeepSeekWorkspaceId): DeepSeekWorkspace | undefined { return this.entities.get(id); }
  list(): DeepSeekWorkspace[] { return this.document.order.map((id) => this.entities.get(workspaceId(id))).filter((entity): entity is DeepSeekWorkspaceEntity => Boolean(entity)); }

  async insertBefore(id: DeepSeekWorkspaceId, beforeId?: DeepSeekWorkspaceId): Promise<DeepSeekWorkspaceId[]> {
    await this.ready();
    if (!this.entities.has(id)) throw new WorkspaceOrderInvalidError(id);
    if (beforeId !== undefined && !this.entities.has(beforeId)) throw new WorkspaceOrderInvalidError(beforeId);
    if (beforeId === id) return this.document.order.map(workspaceId);
    const remaining = this.document.order.filter((entry) => entry !== id);
    const index = beforeId === undefined ? remaining.length : remaining.indexOf(beforeId);
    this.document.order = [...remaining.slice(0, index), id, ...remaining.slice(index)];
    this.writeTail = this.writeTail.then(() => this.persist());
    await this.writeTail;
    this.ctx.emit("workspace/changed", { workspaceId: id, kind: "reordered", workspaceIds: this.document.order.map(String) });
    return this.document.order.map(workspaceId);
  }

  get archivedSessionIds(): readonly string[] { return [...this.document.archivedSessionIds]; }

  async archiveSession(sessionId: string, archived = true): Promise<readonly string[]> {
    await this.ready();
    const host = this.ctx.get("agentHost") as AgentHostRuntime | undefined;
    if (archived && (host?.listSessionHeaders || host?.listAllSessions || host?.listSessions)) {
      const known = host.listSessionHeaders
        ? await host.listSessionHeaders()
        : host.listAllSessions
          ? await host.listAllSessions()
          : await host.listSessions!(defaultAgentWorkspaceDir());
      if (!known.some((entry) => entry && typeof entry === "object" && ((entry as { sessionId?: unknown }).sessionId === sessionId || (entry as { id?: unknown }).id === sessionId))) {
        throw new WorkspaceUnknownSessionError(sessionId);
      }
    }
    const next = new Set(this.document.archivedSessionIds);
    if (archived) next.add(sessionId);
    else next.delete(sessionId);
    this.document.archivedSessionIds = [...next];
    this.writeTail = this.writeTail.then(() => this.persist());
    await this.writeTail;
    this.ctx.emit("workspace/changed", { kind: "archive-changed", sessionId, archived });
    return this.archivedSessionIds;
  }

  async resolveByPath(pathValue: string): Promise<DeepSeekWorkspace | undefined> {
    await this.ready();
    const canonical = await realpath(pathValue);
    return this.list().find((entity) => entity.path === canonical);
  }

  async delete(id: DeepSeekWorkspaceId): Promise<boolean> {
    await this.ready();
    if (!this.entities.delete(id)) return false;
    delete this.document.records[id];
    this.document.order = this.document.order.filter((entry) => entry !== id);
    this.writeTail = this.writeTail.then(() => this.persist());
    await this.writeTail;
    this.ctx.emit("workspace/changed", { workspaceId: id, kind: "deleted" });
    return true;
  }
}
