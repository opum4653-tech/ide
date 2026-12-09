/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from "node:crypto";
import { hydrateWorkingMemoryFromDurable } from "../../context/sessionTracker";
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
  return {
    id: "brain-observational-memory",
    name: "Observational & Working Memory",
    async processInputStep(args: ProcessInputStepArgs) {
      const scopeKey = `thread:${args.threadId}`;
      if (workingMemory && args.sendSignal) {
        const persistedBefore = workingMemory.get(args.threadId);
        hydrateWorkingMemoryFromDurable(args.cwd, {
          editedFiles: persistedBefore.editedFiles,
          verifications: persistedBefore.recentVerifications.map((v) => ({ ...v, at: v.at ?? Date.now() })),
          recentFailures: persistedBefore.recentFailures.map((f) => ({ ...f, at: f.at ?? Date.now() })),
        });
        const synced = await workingMemory.syncFromWorkspaceTracker(args.threadId, args.cwd);
        const block = workingMemory.formatForPrompt(args.threadId);
        if (block && synced.editedFiles.length + synced.notes.length > 0) {
          const cacheKey = createHash("sha1").update(block).digest("hex").slice(0, 12);
          await args.sendSignal({
            category: "state",
            cacheKey: `durable-wm:${cacheKey}`,
            tagName: "workingMemoryState",
            contents: block,
          });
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
