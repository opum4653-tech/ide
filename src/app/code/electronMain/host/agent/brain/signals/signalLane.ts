/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Mastra (`packages/core/src/agent/signals.ts` and `state-signals.ts`):
 *  Copyright (c) 2025 Kepler Software, Inc. — Licensed under the Apache License 2.0.
 *--------------------------------------------------------------------------------------------*/

import type { BrainSignalCategory, SignalQueueStore, StoredBrainSignal } from "@app/storage";

export interface SendSignalOptions {
  id?: string;
  threadId: string;
  category: BrainSignalCategory;
  cacheKey?: string;
  transient?: boolean;
  tagName?: string;
  contents: string;
  attributes?: Record<string, string | number | boolean | undefined>;
  metadata?: Record<string, unknown>;
}

export interface SendStateSignalOptions {
  threadId: string;
  stateId: string;
  cacheKey: string;
  mode?: "snapshot" | "delta";
  contents: string;
  tagName?: string;
  metadata?: Record<string, unknown>;
}

export interface EnqueueSignalResult {
  deduped: boolean;
  signal: StoredBrainSignal;
}

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function formatAttributes(attrs: Record<string, string | number | boolean | undefined> | undefined): string {
  if (!attrs) return "";
  const parts: string[] = [];
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined) continue;
    parts.push(`${k}="${escapeXmlAttr(String(v))}"`);
  }
  return parts.length > 0 ? ` ${parts.join(" ")}` : "";
}

export function formatSignalForContext(signal: StoredBrainSignal): string {
  const payload = (signal.payload ?? {}) as {
    contents?: unknown;
    tagName?: unknown;
    attributes?: Record<string, string | number | boolean | undefined>;
  };
  const contents = typeof payload.contents === "string" ? payload.contents : JSON.stringify(signal.payload ?? "");
  const tagName = typeof payload.tagName === "string" && payload.tagName.trim()
    ? payload.tagName.trim()
    : signal.category === "user"
      ? "user"
      : signal.category === "state"
        ? "stateSignal"
        : signal.category === "reactive"
          ? "reactiveSignal"
          : "notificationSignal";

  const attrs: Record<string, string | number | boolean | undefined> = {
    ...(signal.category === "user" ? { delivery: "while-active" } : {}),
    ...(signal.cacheKey ? { cacheKey: signal.cacheKey } : {}),
    ...(payload.attributes ?? {}),
  };
  return `<${tagName}${formatAttributes(attrs)}>\n${contents}\n</${tagName}>`;
}

export class SignalLane {
  private readonly activeStateVersions = new Map<string, number>();
  /**
   * Last state payload handed to the store, keyed by `threadId::cacheKey`.
   *
   * State signals are never transient, so the store never deletes a persisted
   * state row (it only advances to `consumed`). The store's dedupe is therefore
   * stable for the process lifetime, which lets an identical repeat be suppressed
   * here — before the synchronous write transaction is opened on the main process.
   * Every state sender derives its cacheKey from its contents, so a matching
   * (cacheKey, contents) pair is exactly what the store would have deduped.
   */
  private readonly lastStateSend = new Map<string, { contents: string; signal: StoredBrainSignal }>();

  constructor(private readonly store: SignalQueueStore) {}

  async sendSignal(options: SendSignalOptions): Promise<EnqueueSignalResult> {
    if (options.category === "state" && options.transient) {
      throw new Error("State signals cannot be transient because cross-turn dedupe depends on persisted history.");
    }
    // Only non-transient state signals are ever deduped by the store. Transient
    // signals are deleted on acknowledge, so they must always be re-emitted and
    // must never be suppressed by the memo.
    const memoKey =
      options.category === "state" && !options.transient && options.cacheKey
        ? `${options.threadId}::${options.cacheKey}`
        : null;
    if (memoKey) {
      const prev = this.lastStateSend.get(memoKey);
      if (prev && prev.contents === options.contents) {
        return { deduped: true, signal: prev.signal };
      }
    }
    const res = await this.store.enqueue({
      signalId: options.id,
      threadId: options.threadId,
      category: options.category,
      cacheKey: options.cacheKey,
      transient: options.transient ?? false,
      payload: {
        contents: options.contents,
        ...(options.tagName ? { tagName: options.tagName } : {}),
        ...(options.attributes ? { attributes: options.attributes } : {}),
        ...(options.metadata ? { metadata: options.metadata } : {}),
      },
    });
    if (memoKey) {
      this.lastStateSend.set(memoKey, { contents: options.contents, signal: res.signal });
    }
    return res;
  }

  async sendStateSignal(options: SendStateSignalOptions): Promise<EnqueueSignalResult> {
    const stateKey = `${options.threadId}::${options.stateId}`;
    const nextVersion = (this.activeStateVersions.get(stateKey) ?? 0) + 1;
    const res = await this.sendSignal({
      threadId: options.threadId,
      category: "state",
      cacheKey: `${options.stateId}:${options.cacheKey}`,
      transient: false,
      tagName: options.tagName ?? "stateSignal",
      contents: options.contents,
      attributes: {
        id: options.stateId,
        mode: options.mode ?? "snapshot",
        version: nextVersion,
      },
      metadata: options.metadata,
    });
    if (!res.deduped) {
      this.activeStateVersions.set(stateKey, nextVersion);
    }
    return res;
  }

  async drainPendingForRun(threadId: string, runId: string, limit = 50): Promise<StoredBrainSignal[]> {
    return this.store.takePendingForRun(threadId, runId, limit);
  }

  async acknowledgeRun(runId: string): Promise<{ consumed: number; deletedTransient: number }> {
    return this.store.acknowledgeRun(runId);
  }

  async releaseRun(runId: string): Promise<number> {
    return this.store.releaseRun(runId);
  }
}
