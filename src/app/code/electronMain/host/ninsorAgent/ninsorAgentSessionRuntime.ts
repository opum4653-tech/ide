/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  createAgentSession,
  type AgentSession,
  type AgentSessionEvent,
  type CreateAgentSessionOptions,
} from "@earendil-works/pi-coding-agent";

import {
  bindCoreForSession,
  type BindCoreHostFunctions,
} from "../plugins/ninsorAgentExtensionRunnerBindCore";

export type NinsorAgentSessionEventHandler = (event: AgentSessionEvent, session: AgentSession) => void;

export interface NinsorAgentSessionRuntimeFactory {
  create: (options: CreateAgentSessionOptions) => Promise<{ session: AgentSession }>;
}

export interface NinsorAgentSessionRuntimeOptions {
  factory?: NinsorAgentSessionRuntimeFactory;

  hostBridge?: BindCoreHostFunctions;
}

export interface NinsorAgentSessionRuntimeDisposeOptions {
  abort?: boolean;
}

interface PooledSessionEntry {
  session: AgentSession;
  unsubscribe: (() => void) | null;
  lastActiveAt: number;
  busy: boolean;
}

const MAX_CONCURRENT_SESSIONS = 6;

export class NinsorAgentSessionRuntime {
  private readonly factory: NinsorAgentSessionRuntimeFactory;
  private hostBridge: BindCoreHostFunctions | null;
  private current: AgentSession | null = null;
  private readonly sessions = new Map<string, PooledSessionEntry>();
  private unsubscribe: (() => void) | null = null;
  private eventHandler: NinsorAgentSessionEventHandler | null = null;
  private generation = 0;

  constructor(options: NinsorAgentSessionRuntimeOptions = {}) {
    this.factory = options.factory ?? { create: createAgentSession };
    this.hostBridge = options.hostBridge ?? null;
  }

  get session(): AgentSession | null {
    return this.current;
  }

  getSession(sessionId?: string): AgentSession | null {
    if (!sessionId) return this.current;
    return this.sessions.get(sessionId)?.session ?? (this.current?.sessionId === sessionId ? this.current : null);
  }

  setBusy(sessionId: string, busy: boolean): void {
    const entry = this.sessions.get(sessionId);
    if (entry) {
      entry.busy = busy;
      entry.lastActiveAt = Date.now();
    }
  }

  hasBusySession(): boolean {
    for (const entry of this.sessions.values()) {
      if (entry.busy) return true;
    }
    return false;
  }

  listSessionIds(): string[] {
    return Array.from(this.sessions.keys());
  }

  get sessionId(): string | undefined {
    return this.current?.sessionId;
  }

  get currentGeneration(): number {
    return this.generation;
  }

  private registerSession(session: AgentSession): void {
    const entry: PooledSessionEntry = {
      session,
      unsubscribe: null,
      lastActiveAt: Date.now(),
      busy: false,
    };
    this.sessions.set(session.sessionId, entry);
    this.bindCoreFor(session);
    if (this.eventHandler) {
      this.attachEntry(entry, this.eventHandler);
    }
    void this.evictIdleIfNeeded();
  }

  private async evictIdleIfNeeded(): Promise<void> {
    if (this.sessions.size <= MAX_CONCURRENT_SESSIONS) return;
    const candidates = Array.from(this.sessions.entries())
      .filter(([id, entry]) => !entry.busy && entry.session !== this.current && id !== this.current?.sessionId)
      .sort((a, b) => a[1].lastActiveAt - b[1].lastActiveAt);
    while (this.sessions.size > MAX_CONCURRENT_SESSIONS && candidates.length > 0) {
      const [evictId, entry] = candidates.shift()!;
      this.sessions.delete(evictId);
      entry.unsubscribe?.();
      try {
        await entry.session.abort();
      } catch {
        // ignore abort error during LRU eviction
      }
      entry.session.dispose();
    }
  }

  async create(options: CreateAgentSessionOptions): Promise<AgentSession> {
    if (this.current && !this.sessions.has(this.current.sessionId)) {
      throw new Error("pi-session-runtime: session is already active");
    }
    const created = await this.factory.create(options);
    this.current = created.session;
    this.generation += 1;
    this.registerSession(created.session);
    return created.session;
  }

  async replace(options: CreateAgentSessionOptions): Promise<AgentSession> {
    const requestedId = (options.sessionManager as { getSessionId?: () => string } | undefined)?.getSessionId?.();
    if (requestedId) {
      const existing = this.sessions.get(requestedId);
      if (existing) {
        existing.lastActiveAt = Date.now();
        this.current = existing.session;
        this.generation += 1;
        return existing.session;
      }
    }

    const created = await this.factory.create(options);
    this.current = created.session;
    this.generation += 1;
    this.registerSession(created.session);
    return created.session;
  }

  private bindCoreFor(session: AgentSession): void {
    if (!this.hostBridge) return;
    try {
      bindCoreForSession(session.extensionRunner, this.hostBridge);
    } catch (error) {
      console.warn(
        "[pi-session-runtime] bindCore failed; runner keeps default stubs:",
        error,
      );
    }
  }

  bindCoreIfReady(): void {
    if (!this.hostBridge) return;
    if (this.sessions.size > 0) {
      for (const entry of this.sessions.values()) {
        this.bindCoreFor(entry.session);
      }
      return;
    }
    if (this.current) {
      this.bindCoreFor(this.current);
    }
  }

  installHostBridge(hostBridge: BindCoreHostFunctions): void {
    this.hostBridge = hostBridge;
    this.bindCoreIfReady();
  }

  subscribe(handler: NinsorAgentSessionEventHandler): () => void {
    if (!this.current && this.sessions.size === 0) {
      throw new Error("pi-session-runtime: session is not initialized");
    }
    this.unsubscribe?.();
    this.eventHandler = handler;
    for (const entry of this.sessions.values()) {
      this.attachEntry(entry, handler);
    }
    const unsubAll = () => {
      if (this.eventHandler !== handler) return;
      for (const entry of this.sessions.values()) {
        entry.unsubscribe?.();
        entry.unsubscribe = null;
      }
      this.unsubscribe = null;
      this.eventHandler = null;
    };
    this.unsubscribe = unsubAll;
    return unsubAll;
  }

  private attachEntry(entry: PooledSessionEntry, handler: NinsorAgentSessionEventHandler): void {
    entry.unsubscribe?.();
    const { session } = entry;
    const unsubscribe = session.subscribe((event) => {
      if (!this.sessions.has(session.sessionId)) return;
      handler(event, session);
    });
    let active = true;
    entry.unsubscribe = () => {
      if (!active) return;
      active = false;
      unsubscribe();
      if (entry.unsubscribe) entry.unsubscribe = null;
    };
  }

  async dispose(options: NinsorAgentSessionRuntimeDisposeOptions = {}): Promise<void> {
    const entries = Array.from(this.sessions.values());
    this.sessions.clear();
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.eventHandler = null;
    const fallbackCurrent = this.current;
    this.current = null;
    this.generation += 1;

    for (const entry of entries) {
      entry.unsubscribe?.();
      if (options.abort !== false) {
        try {
          await entry.session.abort();
        } catch {
          // ignore abort error
        }
      }
      entry.session.dispose();
    }

    if (fallbackCurrent && !entries.some((e) => e.session === fallbackCurrent)) {
      if (options.abort !== false) {
        try {
          await fallbackCurrent.abort();
        } catch {
          // ignore
        }
      }
      fallbackCurrent.dispose();
    }
  }
}
