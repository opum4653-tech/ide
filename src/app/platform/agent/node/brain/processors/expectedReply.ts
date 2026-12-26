/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Mastra (`packages/core/src/processors/processors/cross-agent-messaging.ts`):
 *  Copyright (c) 2025 Kepler Software, Inc. — Apache 2.0.
 *--------------------------------------------------------------------------------------------*/

import type { BrainProcessor, ProcessInputStepArgs } from "./processorTypes";

export interface ExpectedReplyEntry {
  threadId: string;
  targetId: string;
  label: string;
  createdAt: number;
  expiresAt: number;
  resolved: boolean;
  summary?: string;
}

export class ExpectedReplyTracker {
  private readonly pending = new Map<string, ExpectedReplyEntry>();

  private key(threadId: string, targetId: string): string {
    return `${threadId}::${targetId}`;
  }

  expectReply(input: {
    threadId: string;
    targetId: string;
    label: string;
    timeoutMs?: number;
  }): ExpectedReplyEntry {
    const now = Date.now();
    const entry: ExpectedReplyEntry = {
      threadId: input.threadId,
      targetId: input.targetId,
      label: input.label,
      createdAt: now,
      expiresAt: now + Math.max(5_000, input.timeoutMs ?? 120_000),
      resolved: false,
    };
    this.pending.set(this.key(input.threadId, input.targetId), entry);
    return entry;
  }

  resolveReply(threadId: string, targetId: string, summary?: string): boolean {
    const k = this.key(threadId, targetId);
    const entry = this.pending.get(k);
    if (!entry) return false;
    entry.resolved = true;
    entry.summary = summary;
    this.pending.delete(k);
    return true;
  }

  listPending(threadId: string, now = Date.now()): ExpectedReplyEntry[] {
    const out: ExpectedReplyEntry[] = [];
    for (const [k, entry] of this.pending) {
      if (entry.expiresAt <= now) {
        this.pending.delete(k);
        continue;
      }
      if (entry.threadId === threadId && !entry.resolved) {
        out.push({ ...entry });
      }
    }
    return out;
  }

  clearThread(threadId: string): void {
    for (const [k, entry] of this.pending) {
      if (entry.threadId === threadId) {
        this.pending.delete(k);
      }
    }
  }
}

export function createExpectedReplyProcessor(tracker: ExpectedReplyTracker): BrainProcessor {
  return {
    id: "brain-expected-reply",
    name: "Cross-Agent Expected Reply Coordinator",
    async processInputStep(args: ProcessInputStepArgs) {
      if (!args.sendSignal) return undefined;
      const pending = tracker.listPending(args.threadId);
      if (pending.length === 0) return undefined;

      const lines = ["<pendingAgentReplies>"];
      for (const item of pending.slice(0, 8)) {
        const waitSec = Math.max(1, Math.round((Date.now() - item.createdAt) / 1000));
        lines.push(`- Waiting on [${item.targetId}] (${item.label}, elapsed ${waitSec}s)`);
      }
      lines.push("Coordinate/wait via `subWait` or `team_status` before finalizing dependent edits.");
      lines.push("</pendingAgentReplies>");

      await args.sendSignal({
        category: "state",
        tagName: "pendingAgentReplies",
        cacheKey: `expected-replies:${pending.map((p) => p.targetId).sort().join(",")}`,
        contents: lines.join("\n"),
      });
      return undefined;
    },
  };
}
