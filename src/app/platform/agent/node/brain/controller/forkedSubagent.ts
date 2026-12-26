/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Mastra (`packages/core/src/agent/subagent.ts`):
 *  Copyright (c) 2025 Kepler Software, Inc. — Licensed under the Apache License 2.0.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";
import type { ThreadBranchManager } from "../memory/threadBranching";
import type { ObservationalMemoryEngine } from "../memory/observationalMemory";
import type { WorkingMemoryManager } from "../memory/workingMemory";

export interface PrepareSubagentContextInput {
  parentThreadId: string;
  childThreadId?: string;
  forked: boolean;
  taskPrompt: string;
}

export interface PreparedSubagentContext {
  childThreadId: string;
  forked: boolean;
  systemContextBlock: string;
}

export class ForkedSubagentCoordinator {
  constructor(
    private readonly branches: ThreadBranchManager,
    private readonly omEngine: ObservationalMemoryEngine,
    private readonly workingMemory: WorkingMemoryManager,
  ) {}

  async prepareContext(input: PrepareSubagentContextInput): Promise<PreparedSubagentContext> {
    const childThreadId = input.childThreadId ?? `sub-${randomUUID()}`;
    if (!input.forked) {
      return {
        childThreadId,
        forked: false,
        systemContextBlock: input.taskPrompt,
      };
    }

    await this.branches.forkThread({
      parentThreadId: input.parentThreadId,
      childThreadId,
      copyObservationalMemory: true,
      copyWorkingMemory: true,
      metadata: { kind: "forked-subagent" },
    });

    const wmBlock = this.workingMemory.formatForPrompt(childThreadId);
    const projectedOm = this.omEngine.projectContextMessages(`thread:${childThreadId}`, []);
    const omText = projectedOm
      .map((m) => (typeof (m as { content?: unknown }).content === "string" ? String((m as { content: string }).content) : ""))
      .filter(Boolean)
      .join("\n\n");

    const sections = [omText, wmBlock, `<delegatedTask>\n${input.taskPrompt}\n</delegatedTask>`].filter(Boolean);
    return {
      childThreadId,
      forked: true,
      systemContextBlock: sections.join("\n\n"),
    };
  }
}
