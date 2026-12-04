/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Background Summarization State Machine & Structured 8-Section Compaction Template
 * ported from VS Code Copilot Chat (`backgroundSummarizer.ts` & `summarizedConversationHistory.tsx`).
 */

export type BackgroundSummarizationState = "Idle" | "InProgress" | "Completed" | "Failed";

export interface BackgroundSummarizationResult {
  readonly summary: string;
  readonly tokenUsage?: number;
  readonly completedAt: number;
}

export const COPILOT_COMPACTION_SECTIONS = [
  "1. Conversation Overview (Primary user requests, constraints, and intent evolution)",
  "2. Technical Foundation (Frameworks, build scripts, toolchain, architecture invariants)",
  "3. Codebase Status (Exact file paths inspected/edited, key symbols, and dependencies)",
  "4. Problem Resolution (Root causes isolated, solutions applied, remaining bugs)",
  "5. Progress Tracking (Completed verified items vs pending tasks)",
  "6. Active Work State (Immediate focus and unresolved compiler/runtime state)",
  "7. Recent Operations (Last commands/tool runs and exact exit/test results)",
  "8. Continuation Plan (Ordered immediate next concrete steps)",
] as const;

export function buildStructuredCompactionPrompt(extraSections: readonly string[] = []): string {
  return [
    "Produce a structured continuation handoff preserving these exact sections:",
    ...COPILOT_COMPACTION_SECTIONS,
    ...extraSections.filter((s) => s.trim().length > 0),
  ].join("\n\n");
}

export class BackgroundSummarizer {
  private stateValue: BackgroundSummarizationState = "Idle";
  private resultValue: BackgroundSummarizationResult | undefined;
  private errorValue: unknown;
  private inFlight: Promise<void> | undefined;
  private aborted = false;

  get state(): BackgroundSummarizationState {
    return this.stateValue;
  }

  get error(): unknown {
    return this.errorValue;
  }

  start(work: () => Promise<BackgroundSummarizationResult>): void {
    if (this.stateValue !== "Idle" && this.stateValue !== "Failed") {
      return;
    }
    this.aborted = false;
    this.stateValue = "InProgress";
    this.errorValue = undefined;
    this.inFlight = work().then(
      (res) => {
        if (this.aborted || this.stateValue !== "InProgress") return;
        this.resultValue = res;
        this.stateValue = "Completed";
      },
      (err) => {
        if (this.aborted || this.stateValue !== "InProgress") return;
        this.errorValue = err;
        this.stateValue = "Failed";
      },
    );
  }

  async waitForCompletion(): Promise<void> {
    if (this.inFlight) {
      await this.inFlight;
    }
  }

  consumeAndReset(): BackgroundSummarizationResult | undefined {
    if (this.stateValue === "InProgress") return undefined;
    const result = this.resultValue;
    this.stateValue = "Idle";
    this.resultValue = undefined;
    this.errorValue = undefined;
    this.inFlight = undefined;
    return result;
  }

  cancel(): void {
    this.aborted = true;
    this.stateValue = "Idle";
    this.resultValue = undefined;
    this.errorValue = undefined;
    this.inFlight = undefined;
  }
}
