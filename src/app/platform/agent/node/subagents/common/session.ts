/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AgentSession } from "@earendil-works/pi-coding-agent";
import { beginTraceSpan, resolveTraceContext, type BrainTraceSpanHandle } from "../../brain/observability/trace";

/** Open `brain.subagent.*` spans keyed by subagentId so delegation is attributable to the parent trace. */
const subagentSpans = new Map<string, BrainTraceSpanHandle>();

function sanitizeSubagentLabel(label: string): string {
  return label.replace(/[^A-Za-z0-9_.:-]/g, "_").slice(0, 48) || "subagent";
}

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
    phase: "spawned" | "progress" | "finished";
    subagentId: string;
    subagentType: string;
    status: "running" | "completed" | "failed" | "cancelled";
    description?: string;
    toolCallCount?: number;
    durationMs?: number;
    error?: string;
  },
): void {
  if (payload.phase === "spawned") {
    subagentSpans.get(payload.subagentId)?.end();
    subagentSpans.set(
      payload.subagentId,
      beginTraceSpan(
        `brain.subagent.${sanitizeSubagentLabel(payload.subagentType)}`,
        resolveTraceContext(payload.sessionId),
      ),
    );
  } else if (payload.phase === "finished") {
    const span = subagentSpans.get(payload.subagentId);
    if (span) {
      subagentSpans.delete(payload.subagentId);
      span.end({ status: payload.status });
    }
  }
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
