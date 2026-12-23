/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Mastra (`packages/memory/src/branching/`):
 *  Copyright (c) 2025 Kepler Software, Inc. — Licensed under the Apache License 2.0.
 *--------------------------------------------------------------------------------------------*/

import type {
  ObservationalMemoryStore,
  ThreadBranchRecord,
  ThreadStateStore,
} from "@app/storage";
import type { BrainWorkingMemory } from "../../../../../src/app/platform/agent/common/brainTypes";

export class ThreadBranchManager {
  constructor(
    private readonly threadStore: ThreadStateStore,
    private readonly omStore: ObservationalMemoryStore,
  ) {}

  async forkThread(input: {
    parentThreadId: string;
    childThreadId: string;
    forkEntryId?: string;
    copyObservationalMemory?: boolean;
    copyWorkingMemory?: boolean;
    metadata?: Record<string, unknown>;
  }): Promise<ThreadBranchRecord> {
    if (!input.parentThreadId || !input.childThreadId || input.parentThreadId === input.childThreadId) {
      throw new Error("Invalid thread fork parameters: parentThreadId and childThreadId must differ.");
    }

    await this.threadStore.createBranch({
      threadId: input.childThreadId,
      parentThreadId: input.parentThreadId,
      forkEntryId: input.forkEntryId,
      state: "pending",
      metadata: input.metadata,
    });

    if (input.copyWorkingMemory !== false) {
      const parentWm = this.threadStore.getState<BrainWorkingMemory>(input.parentThreadId, "workingMemory");
      if (parentWm) {
        await this.threadStore.setState(input.childThreadId, "workingMemory", structuredClone(parentWm.value));
      }
    }

    if (input.copyObservationalMemory !== false) {
      const parentScope = `thread:${input.parentThreadId}`;
      const childScope = `thread:${input.childThreadId}`;
      const parentHead = this.omStore.getHeadRecord(parentScope);
      if (parentHead && parentHead.activeObservations.trim()) {
        await this.omStore.getOrCreateHeadRecord({
          scopeKey: childScope,
          threadId: input.childThreadId,
          resourceId: parentHead.resourceId,
        });
        await this.omStore.appendSyncObservation({
          scopeKey: childScope,
          observationsText: parentHead.activeObservations,
          lastObservedAt: parentHead.lastObservedAt ?? new Date().toISOString(),
          observedMessageIds: parentHead.observedMessageIds,
        });
      }
    }

    const ready = await this.threadStore.markBranchReady(input.childThreadId);
    if (!ready) {
      throw new Error(`Failed to finalize branch ${input.childThreadId}`);
    }
    return ready;
  }

  getBranchInfo(threadId: string): ThreadBranchRecord | undefined {
    return this.threadStore.getBranch(threadId);
  }

  listBranches(parentThreadId: string): ThreadBranchRecord[] {
    return this.threadStore.listChildBranches(parentThreadId, true);
  }
}
