/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from "node:crypto";
import { getWorkingMemorySnapshot, hydrateWorkingMemoryFromDurable } from "../../../../../src/app/code/electronMain/host/context/sessionTracker";
import type { BrainProcessor, ProcessInputStepArgs, ProcessOutputResultArgs } from "../processors/processorTypes";
import { markCompactionCompleted } from "./compactionWatchdog";
import { type KnowledgeService, normalizeWorkspaceScope } from "./knowledgeService";
import type { ObservationalMemoryEngine } from "./observationalMemory";
import type { WorkingMemoryManager } from "./workingMemory";

export function createObservationalMemoryProcessor(
  omEngine: ObservationalMemoryEngine,
  workingMemory?: WorkingMemoryManager,
  knowledge?: KnowledgeService,
): BrainProcessor {
  const lastStepStateByThread = new Map<string, string>();
  return {
    id: "brain-observational-memory",
    name: "Observational & Working Memory",
    async processInputStep(args: ProcessInputStepArgs) {
      const scopeKey = `thread:${args.threadId}`;
      if (workingMemory && args.sendSignal) {
        const computeStateSig = (
          persisted: ReturnType<WorkingMemoryManager["get"]>,
          live: ReturnType<typeof getWorkingMemorySnapshot>,
        ) =>
          [
            persisted.editedFiles.length,
            persisted.exploredFiles?.length ?? 0,
            persisted.discoveries?.length ?? 0,
            persisted.decisions?.length ?? 0,
            persisted.completedWork?.length ?? 0,
            persisted.notes.length,
            live.editedFiles.length,
            live.exploredFiles.length,
            live.discoveries.length,
            live.decisions.length,
            live.completedWork.length,
            live.verifications.length,
            live.recentFailures.length,
            live.activeFocus ?? "",
          ].join(":");

        const persistedBefore = workingMemory.get(args.threadId);
        const liveBefore = getWorkingMemorySnapshot(args.cwd);
        const stateSig = computeStateSig(persistedBefore, liveBefore);
        if (args.stepIndex === 0 || lastStepStateByThread.get(args.threadId) !== stateSig) {
          hydrateWorkingMemoryFromDurable(args.cwd, {
            editedFiles: persistedBefore.editedFiles,
            exploredFiles: persistedBefore.exploredFiles,
            discoveries: persistedBefore.discoveries,
            decisions: persistedBefore.decisions,
            completedWork: persistedBefore.completedWork,
            verifications: persistedBefore.recentVerifications.map((v) => ({ ...v, at: v.at ?? Date.now() })),
            recentFailures: persistedBefore.recentFailures.map((f) => ({ ...f, at: f.at ?? Date.now() })),
          });
          await workingMemory.syncFromWorkspaceTracker(args.threadId, args.cwd);
          const persistedAfter = workingMemory.get(args.threadId);
          const liveAfter = getWorkingMemorySnapshot(args.cwd);
          lastStepStateByThread.set(args.threadId, computeStateSig(persistedAfter, liveAfter));
          const hasRichDurableOrActiveState = Boolean(
            persistedAfter.projectOverview?.trim() ||
              persistedAfter.activeFocus?.trim() ||
              persistedAfter.notes.length > 0 ||
              persistedAfter.editedFiles.length > 0 ||
              (persistedAfter.discoveries?.length ?? 0) > 0 ||
              (persistedAfter.decisions?.length ?? 0) > 0 ||
              (persistedAfter.completedWork?.length ?? 0) > 0 ||
              liveAfter.editedFiles.length > 0 ||
              liveAfter.discoveries.length > 0 ||
              liveAfter.decisions.length > 0 ||
              liveAfter.completedWork.length > 0 ||
              liveAfter.verifications.length > 0 ||
              liveAfter.recentFailures.length > 0,
          );
          // Skip injecting redundant mid-step <workingMemoryState> user blocks when only bare
          // exploredFiles exist (promptBuilder already injects live <workingMemory> at turn boundary).
          if (hasRichDurableOrActiveState || args.messages.length > 6) {
            const block = workingMemory.formatForPrompt(args.threadId);
            if (block) {
              const cacheKey = createHash("sha1").update(block).digest("hex").slice(0, 12);
              await args.sendSignal({
                category: "state",
                cacheKey: `durable-wm:${cacheKey}`,
                tagName: "workingMemoryState",
                contents: block,
              });
            }
          }
        }
      }

      const projected = omEngine.projectContextMessages(scopeKey, args.messages);
      if (projected.length !== args.messages.length) {
        return { messages: projected };
      }
      return undefined;
    },

    async processOutputResult(args: ProcessOutputResultArgs) {
      const scopeKey = `thread:${args.threadId}`;
      if (workingMemory) {
        await workingMemory.syncFromWorkspaceTracker(args.threadId, args.cwd);
      }
      const record = await omEngine.processTurnMessages({
        scopeKey,
        threadId: args.threadId,
        messages: args.messages,
      });
      if (knowledge && record.activeObservations) {
        await knowledge.indexObservationalSummary(normalizeWorkspaceScope(args.cwd), record.recordId, record.activeObservations).catch(() => undefined);
      }
      markCompactionCompleted(scopeKey);
    },
  };
}
