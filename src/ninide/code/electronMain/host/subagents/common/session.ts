/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AgentSession } from "@earendil-works/pi-coding-agent";

export interface CombinedAbortSignalHandle {
  signal: AbortSignal;
  dispose: () => void;
}

/**
 * Merges external caller/UI abort signals into a single child AbortSignal and cleans up listeners safely.
 */
export function combineSubagentAbortSignals(
  ...sources: Array<AbortSignal | undefined>
): CombinedAbortSignalHandle {
  const controller = new AbortController();
  const relay = () => controller.abort();
  const attached: AbortSignal[] = [];
  for (const src of sources) {
    if (!src) continue;
    if (src.aborted) {
      controller.abort();
      continue;
    }
    src.addEventListener("abort", relay, { once: true });
    attached.push(src);
  }
  return {
    signal: controller.signal,
    dispose: () => {
      for (const src of attached) {
        src.removeEventListener("abort", relay);
      }
    },
  };
}

/**
 * Emits normalized `pi://subagent` lifecycle events for Main Chat progress cards and inspectors.
 */
export function emitSubagentLifecycle(
  emitRendererEvent: (channel: string, payload: unknown) => void,
  payload: {
    sessionId: string;
    phase: "spawned" | "finished";
    subagentId: string;
    subagentType: string;
    status: "running" | "completed" | "failed" | "cancelled";
  },
): void {
  emitRendererEvent("pi://subagent", payload);
}

/**
 * Ensures UI/lock release hooks run BEFORE awaiting slow session teardown (`session.dispose()`).
 */
export async function finalizeChildAgentSession(
  childSession: AgentSession | null,
  beforeDispose?: () => void,
): Promise<void> {
  try {
    beforeDispose?.();
  } finally {
    if (childSession) {
      await Promise.resolve(childSession.dispose()).catch(() => {});
    }
  }
}
