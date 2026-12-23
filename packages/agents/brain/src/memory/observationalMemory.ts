/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Mastra (`packages/memory/src/processors/observational-memory/observational-memory.ts` & `ARCHITECTURE.md`):
 *  Copyright (c) 2025 Kepler Software, Inc. — Licensed under the Apache License 2.0.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from "node:crypto";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { ObservationalMemoryRecord, ObservationalMemoryStore } from "@app/storage";
import type { BrainOmProgress } from "../../../../../src/app/platform/agent/common/brainTypes";
import type { BrainModelInvoker } from "../modelAdapter";
import {
  estimateAgentMessageTokens,
  estimateTextTokens,
  formatMessagesForObserver,
  getAgentMessageTimestamp,
  OBSERVER_SYSTEM_PROMPT,
  parseObserverOutput,
  REFLECTOR_SYSTEM_PROMPT,
} from "./observerFormat";

export interface ObservationalMemoryOptions {
  bufferTokens?: number;
  messageTokens?: number;
  observationTokens?: number;
  retentionTailMessages?: number;
  modelInvoker?: BrainModelInvoker;
  onProgress?: (progress: BrainOmProgress) => void;
}

interface MessageSlice {
  id: string;
  timestampMs: number;
  tokens: number;
  message: AgentMessage;
}

function stableMessageId(message: AgentMessage, idx: number): string {
  const explicitId = (message as { id?: unknown }).id;
  if (typeof explicitId === "string" && explicitId.length > 0) return explicitId;
  const ts = getAgentMessageTimestamp(message, idx);
  const role = String((message as { role?: unknown }).role ?? "u");
  return `${role}:${ts}:${idx}`;
}

export class ObservationalMemoryEngine {
  private readonly bufferTokens: number;
  private readonly messageTokens: number;
  private readonly observationTokens: number;
  private readonly retentionTailMessages: number;
  private readonly inflightBuffers = new Map<string, Promise<void>>();
  private readonly modelInvoker?: BrainModelInvoker;
  private readonly onProgress?: (progress: BrainOmProgress) => void;

  constructor(
    private readonly store: ObservationalMemoryStore,
    options: ObservationalMemoryOptions = {},
  ) {
    this.bufferTokens = options.bufferTokens ?? 20_000;
    this.messageTokens = options.messageTokens ?? 56_000;
    this.observationTokens = options.observationTokens ?? 16_000;
    this.retentionTailMessages = Math.max(1, options.retentionTailMessages ?? 4);
    this.modelInvoker = options.modelInvoker;
    this.onProgress = options.onProgress;
  }

  private emitProgress(record: ObservationalMemoryRecord): void {
    if (!this.onProgress) return;
    this.onProgress({
      scopeKey: record.scopeKey,
      generationCount: record.generationCount,
      pendingTokens: record.pendingMessageTokens,
      bufferedChunks: record.bufferedChunks.length,
      activeObservationTokens: estimateTextTokens(record.activeObservations),
      isObserving: Boolean(record.flags.isObserving),
      isReflecting: Boolean(record.flags.isReflecting),
      isBuffering: Boolean(record.flags.isBufferingObservation),
      ...(record.lastObservedAt ? { lastObservedAt: record.lastObservedAt } : {}),
    });
  }

  private computeUnobservedSlices(
    record: ObservationalMemoryRecord,
    messages: readonly AgentMessage[],
  ): MessageSlice[] {
    const cursorMs = record.lastObservedAt ? Date.parse(record.lastObservedAt) : 0;
    const observedSet = new Set(record.observedMessageIds);
    const slices: MessageSlice[] = [];
    for (let i = 0; i < messages.length; i++) {
      const msg = messages[i]!;
      const id = stableMessageId(msg, i);
      const ts = getAgentMessageTimestamp(msg, i + 1);
      if (observedSet.has(id)) continue;
      if (cursorMs > 0 && ts <= cursorMs) continue;
      slices.push({
        id,
        timestampMs: ts,
        tokens: estimateAgentMessageTokens(msg),
        message: msg,
      });
    }
    return slices;
  }

  async waitForBuffering(scopeKey: string, timeoutMs = 15_000): Promise<void> {
    const pending = this.inflightBuffers.get(scopeKey);
    if (!pending) return;
    await Promise.race([
      pending.catch(() => undefined),
      new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
  }

  private async summarizeMessagesWithModel(
    systemPrompt: string,
    messages: readonly AgentMessage[],
  ): Promise<string> {
    if (this.modelInvoker) {
      const raw = await this.modelInvoker({
        systemPrompt,
        userPrompt: `Conversation window to observe:\n\n${formatMessagesForObserver(messages)}`,
        role: "fast",
        reasoningEffort: "low",
      });
      const parsed = parseObserverOutput(raw);
      if (parsed.observations) return parsed.observations;
    }
    // Deterministic extractive fallback when ModelRuntime is unavailable: retain file references, tool calls, decisions, and outcomes.
    return messages
      .map((m, i) => {
        const ts = new Date(getAgentMessageTimestamp(m, Date.now() + i)).toISOString().slice(11, 16);
        const role = String((m as { role?: unknown }).role ?? "msg");
        const formatted = formatMessagesForObserver([m]);
        const lines = formatted
          .split(/\r?\n/u)
          .map((l) => l.trim())
          .filter(Boolean);
        const firstLine = (lines[0] ?? "").slice(0, 220);
        const fileHits = [...new Set(formatted.match(/[\w./\\-]+\.(?:ts|tsx|js|jsx|json|md|py|php|css|html|yaml|yml)\b/g) ?? [])].slice(0, 8);
        const fileNote = fileHits.length > 0 ? ` [files: ${fileHits.join(", ")}]` : "";
        return `* (${ts}) [${role}] ${firstLine}${fileNote}`;
      })
      .join("\n");
  }

  private async reflectObservationsWithModel(activeObservations: string): Promise<string> {
    if (this.modelInvoker) {
      const raw = await this.modelInvoker({
        systemPrompt: REFLECTOR_SYSTEM_PROMPT,
        userPrompt: `Consolidate these observations without dropping concrete facts:\n\n<observations>\n${activeObservations}\n</observations>`,
        role: "fast",
        reasoningEffort: "low",
      });
      const parsed = parseObserverOutput(raw);
      if (parsed.observations) return parsed.observations;
    }
    const lines = activeObservations.split(/\r?\n/u).map((l) => l.trim()).filter(Boolean);
    return [...new Set(lines)].join("\n");
  }

  async processTurnMessages(input: {
    scopeKey: string;
    threadId?: string;
    resourceId?: string;
    messages: readonly AgentMessage[];
  }): Promise<ObservationalMemoryRecord> {
    const head = await this.store.getOrCreateHeadRecord({
      scopeKey: input.scopeKey,
      threadId: input.threadId,
      resourceId: input.resourceId,
    });
    const unobserved = this.computeUnobservedSlices(head, input.messages);
    const pendingTokens = unobserved.reduce((sum, s) => sum + s.tokens, 0);
    await this.store.updatePendingTokens(input.scopeKey, pendingTokens);

    // Trigger non-blocking async buffer if pending crosses bufferTokens and not yet blocking
    if (pendingTokens >= this.bufferTokens && pendingTokens < this.messageTokens) {
      this.startAsyncBuffer(head, unobserved);
      const updated = this.store.getHeadRecord(input.scopeKey) ?? head;
      this.emitProgress(updated);
      return updated;
    }

    // Threshold reached: wait for active buffer, activate chunks, observe tail, reflect if needed
    if (pendingTokens >= this.messageTokens) {
      await this.waitForBuffering(input.scopeKey);
      let current = this.store.getHeadRecord(input.scopeKey) ?? head;

      if (current.bufferedChunks.length > 0) {
        const chunkIds = current.bufferedChunks.map((c) => c.chunkId);
        const swapped = await this.store.swapBufferedToActive({
          scopeKey: input.scopeKey,
          chunkIds,
        });
        current = swapped.record;
      }

      const remaining = this.computeUnobservedSlices(current, input.messages);
      const cutCount = Math.max(0, remaining.length - this.retentionTailMessages);
      if (cutCount > 0) {
        const toObserve = remaining.slice(0, cutCount);
        await this.store.updateFlags(input.scopeKey, { isObserving: true });
        try {
          const text = await this.summarizeMessagesWithModel(
            OBSERVER_SYSTEM_PROMPT,
            toObserve.map((s) => s.message),
          );
          const lastSlice = toObserve[toObserve.length - 1]!;
          current = await this.store.appendSyncObservation({
            scopeKey: input.scopeKey,
            observationsText: text,
            lastObservedAt: new Date(lastSlice.timestampMs).toISOString(),
            observedMessageIds: toObserve.map((s) => s.id),
          });
        } finally {
          await this.store.updateFlags(input.scopeKey, { isObserving: false });
        }
      }

      if (estimateTextTokens(current.activeObservations) >= this.observationTokens) {
        current = await this.runReflection(input.scopeKey, current);
      }

      this.emitProgress(current);
      return current;
    }

    const latest = this.store.getHeadRecord(input.scopeKey) ?? head;
    this.emitProgress(latest);
    return latest;
  }

  private startAsyncBuffer(head: ObservationalMemoryRecord, unobserved: readonly MessageSlice[]): void {
    if (this.inflightBuffers.has(head.scopeKey)) return;
    const cutCount = Math.max(0, unobserved.length - this.retentionTailMessages);
    if (cutCount <= 0) return;

    const alreadyBufferedMs = head.lastBufferedAtTime ? Date.parse(head.lastBufferedAtTime) : 0;
    const candidates = unobserved
      .slice(0, cutCount)
      .filter((s) => alreadyBufferedMs === 0 || s.timestampMs > alreadyBufferedMs);
    if (candidates.length === 0) return;

    const cycleId = createHash("sha1")
      .update(candidates.map((c) => c.id).join("|"))
      .digest("hex")
      .slice(0, 16);

    const task = (async () => {
      await this.store.updateFlags(head.scopeKey, { isBufferingObservation: true });
      try {
        const content = await this.summarizeMessagesWithModel(
          OBSERVER_SYSTEM_PROMPT,
          candidates.map((c) => c.message),
        );
        const startAt = new Date(candidates[0]!.timestampMs).toISOString();
        const lastObservedAt = new Date(candidates[candidates.length - 1]!.timestampMs).toISOString();
        const tokenCount = candidates.reduce((sum, c) => sum + c.tokens, 0);
        await this.store.appendBufferedChunk({
          scopeKey: head.scopeKey,
          targetRecordId: head.recordId,
          cycleId,
          startAt,
          lastObservedAt,
          tokenCount,
          content,
        });
      } finally {
        await this.store.updateFlags(head.scopeKey, { isBufferingObservation: false });
        this.inflightBuffers.delete(head.scopeKey);
        const refreshed = this.store.getHeadRecord(head.scopeKey);
        if (refreshed) this.emitProgress(refreshed);
      }
    })();

    this.inflightBuffers.set(head.scopeKey, task);
  }

  private async runReflection(
    scopeKey: string,
    head: ObservationalMemoryRecord,
  ): Promise<ObservationalMemoryRecord> {
    const snapshotLines = head.activeObservations ? head.activeObservations.split(/\r?\n/u) : [];
    if (snapshotLines.length === 0) return head;

    await this.store.updateFlags(scopeKey, { isReflecting: true });
    try {
      const reflected = await this.reflectObservationsWithModel(head.activeObservations);
      return await this.store.createReflectionGeneration({
        scopeKey,
        reflectedText: reflected,
        reflectedLineCount: snapshotLines.length,
      });
    } finally {
      await this.store.updateFlags(scopeKey, { isReflecting: false });
    }
  }

  projectContextMessages(scopeKey: string, messages: readonly AgentMessage[]): AgentMessage[] {
    const head = this.store.getHeadRecord(scopeKey);
    if (!head || !head.activeObservations.trim()) {
      return [...messages];
    }
    const unobserved = this.computeUnobservedSlices(head, messages);
    const memoryMessage: AgentMessage = {
      role: "user",
      content: `<observationalMemory generation="${head.generationCount}">\n${head.activeObservations}\n</observationalMemory>`,
      timestamp: Date.now(),
    };
    return [memoryMessage, ...unobserved.map((s) => s.message)];
  }
}
