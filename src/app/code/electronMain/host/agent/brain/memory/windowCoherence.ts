/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ThreadStateRevisionError } from "@app/storage";

export interface StateCoherenceNotice {
  threadId: string;
  slotKey: string;
  revision: number;
  updatedAt: number;
}

type CoherenceListener = (notice: StateCoherenceNotice) => void;

export class WindowCoherenceBus {
  private readonly listeners = new Set<CoherenceListener>();
  private readonly latestRevisions = new Map<string, number>();

  onChange(listener: CoherenceListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  publish(threadId: string, slotKey: string, revision: number): void {
    const key = `${threadId}::${slotKey}`;
    const prev = this.latestRevisions.get(key) ?? 0;
    if (revision <= prev) return;
    this.latestRevisions.set(key, revision);
    const notice: StateCoherenceNotice = { threadId, slotKey, revision, updatedAt: Date.now() };
    for (const listener of this.listeners) {
      try {
        listener(notice);
      } catch {
        // Isolate observer failures
      }
    }
  }

  knownRevision(threadId: string, slotKey: string): number {
    return this.latestRevisions.get(`${threadId}::${slotKey}`) ?? 0;
  }

  reset(): void {
    this.listeners.clear();
    this.latestRevisions.clear();
  }
}

const sharedBus = new WindowCoherenceBus();

export function getWindowCoherenceBus(): WindowCoherenceBus {
  return sharedBus;
}

export async function runWithRevisionCasRetry<T>(
  attempt: () => Promise<T>,
  maxRetries = 4,
): Promise<T> {
  let tries = 0;
  for (;;) {
    try {
      return await attempt();
    } catch (err) {
      if (err instanceof ThreadStateRevisionError && tries < maxRetries) {
        tries += 1;
        continue;
      }
      throw err;
    }
  }
}
