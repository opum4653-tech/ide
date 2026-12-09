/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from OpenHands (`openhands-sdk/openhands/sdk/critic/`):
 *  Copyright (c) 2024 All Hands AI — MIT License.
 *--------------------------------------------------------------------------------------------*/

import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { BrainOpsStore } from "@app/storage";
import { getWorkingMemorySnapshot, isVerificationStale } from "../../context/sessionTracker";
import type { BrainModelInvoker } from "../modelAdapter";

export const CRITIC_SCORER_ID = "critic-gate";
export const CRITIC_PASS_THRESHOLD = 0.65;

export interface CriticEvaluationInput {
  sessionId: string;
  threadId: string;
  runId: string;
  cwd: string;
  objective?: string;
  lastUserMessage?: string;
  lastAssistantText: string;
  messages: readonly AgentMessage[];
  enableModelCritique?: boolean;
}

export interface CriticVerdict {
  evaluated: boolean;
  skippedReason?: string;
  score: number;
  passed: boolean;
  critique: string;
  missingChecks: string[];
}

function extractRecentToolNames(messages: readonly AgentMessage[]): string[] {
  const names: string[] = [];
  for (const msg of messages.slice(-14)) {
    const m = msg as { role?: unknown; toolName?: unknown; content?: unknown };
    if (m.role === "toolResult" && typeof m.toolName === "string") {
      names.push(m.toolName);
    } else if (m.role === "assistant" && Array.isArray(m.content)) {
      for (const part of m.content) {
        if (part && typeof part === "object" && (part as { type?: unknown }).type === "toolCall") {
          const name = (part as { name?: unknown }).name;
          if (typeof name === "string") names.push(name);
        }
      }
    }
  }
  return names;
}

const MUTATING_TOOLS = new Set([
  "edit",
  "edit_file",
  "write",
  "write_file",
  "multiEdit",
  "multi_edit",
  "apply_patch",
  "bash",
  "powershell",
  "pwsh",
  "dbExec",
  "cfgPatch",
  "swarmMerge",
]);

/**
 * Triggers post-settlement self-critique ONLY when workspace mutations occurred
 * or an autonomous goal is active — read-only Q&A turns skip with zero latency overhead.
 */
export function shouldRunCriticGate(input: CriticEvaluationInput): boolean {
  if (input.objective?.trim()) return true;
  const mem = getWorkingMemorySnapshot(input.cwd);
  if (mem.editedFiles.length > 0) return true;
  const recentTools = extractRecentToolNames(input.messages);
  return recentTools.some((t) => MUTATING_TOOLS.has(t));
}

export class CriticGateEvaluator {
  private readonly retryBudgetByThread = new Map<string, number>();

  constructor(
    private readonly opsStore?: BrainOpsStore,
    private readonly modelInvoker?: BrainModelInvoker,
  ) {}

  resetRetryBudget(threadId: string): void {
    this.retryBudgetByThread.delete(threadId);
  }

  async evaluate(input: CriticEvaluationInput): Promise<CriticVerdict> {
    if (!shouldRunCriticGate(input)) {
      return {
        evaluated: false,
        skippedReason: "read_only_turn",
        score: 1,
        passed: true,
        critique: "",
        missingChecks: [],
      };
    }

    const mem = getWorkingMemorySnapshot(input.cwd);
    const missingChecks: string[] = [];
    let score = 0.92;
    const notes: string[] = [];

    const latestVerification = mem.verifications[mem.verifications.length - 1];
    const latestFailure = mem.recentFailures[mem.recentFailures.length - 1];

    if (mem.editedFiles.length > 0 && !latestVerification) {
      score -= 0.35;
      missingChecks.push("Run relevant typecheck, unit test, or build verification after editing files.");
      notes.push(`Edited ${mem.editedFiles.length} file(s) with zero verification receipts recorded.`);
    } else if (latestVerification && !latestVerification.ok) {
      score -= 0.45;
      missingChecks.push(`Fix failing check '${latestVerification.tool}' before concluding.`);
      notes.push(`Latest verification (${latestVerification.tool}) failed.`);
    } else if (isVerificationStale(mem, latestVerification)) {
      score -= 0.35;
      missingChecks.push("Re-run relevant verification after the latest file edits (prior verification is stale).");
      notes.push(`Latest verification (${latestVerification!.tool}) preceded subsequent file edits.`);
    }

    if (latestFailure && (!latestVerification || latestFailure.at > latestVerification.at)) {
      score -= 0.2;
      missingChecks.push(`Confirm recent error in '${latestFailure.tool}' is resolved and re-verified.`);
      notes.push(`Unresolved failure after last check: ${latestFailure.summary.slice(0, 140)}`);
    }

    if (
      input.lastAssistantText.length < 40 &&
      /\b(done|completed|fixed|finished)\b/i.test(input.lastAssistantText) &&
      mem.editedFiles.length > 0 &&
      !latestVerification?.ok
    ) {
      score -= 0.15;
    }

    // Optional lightweight model-based critic check when requested and deterministic checks passed so far
    if (input.enableModelCritique && this.modelInvoker && score >= CRITIC_PASS_THRESHOLD) {
      try {
        const raw = await this.modelInvoker({
          role: "fast",
          systemPrompt:
            'Evaluate if this coding response safely satisfies the request without skipped checks. Respond JSON only: {"score":0..1,"critique":"short","missingChecks":[]}',
          userPrompt: [
            `Task: ${(input.objective || input.lastUserMessage || "").slice(0, 500)}`,
            `Edited files: ${mem.editedFiles.join(", ") || "none"}`,
            `Latest verification: ${latestVerification ? `${latestVerification.tool}=${latestVerification.ok}` : "none"}`,
            `Assistant reply: ${input.lastAssistantText.slice(0, 800)}`,
          ].join("\n"),
        });
        const match = raw.match(/\{[\s\S]*\}/);
        if (match) {
          const parsed = JSON.parse(match[0]) as { score?: number; critique?: string; missingChecks?: unknown[] };
          if (typeof parsed.score === "number" && Number.isFinite(parsed.score)) {
            score = Math.min(score, Math.max(0, Math.min(1, parsed.score)));
          }
          if (typeof parsed.critique === "string" && parsed.critique.trim()) {
            notes.push(parsed.critique.trim());
          }
          if (Array.isArray(parsed.missingChecks)) {
            for (const c of parsed.missingChecks) {
              if (typeof c === "string" && c.trim()) missingChecks.push(c.trim());
            }
          }
        }
      } catch {
        // Non-fatal fallback to deterministic critic score
      }
    }

    score = Number(Math.max(0, Math.min(1, score)).toFixed(3));
    const passed = score >= CRITIC_PASS_THRESHOLD && missingChecks.length === 0;
    const critique = notes.join(" ") || (passed ? "Post-edit critic checks passed." : "Verification incomplete.");

    const retries = this.retryBudgetByThread.get(input.threadId) ?? 0;
    const shouldAllowRetry = !passed && retries < 1;
    if (shouldAllowRetry) {
      this.retryBudgetByThread.set(input.threadId, retries + 1);
    }

    if (this.opsStore) {
      await this.opsStore
        .recordScore({
          scorerId: CRITIC_SCORER_ID,
          runId: input.runId,
          sessionId: input.sessionId,
          threadId: input.threadId,
          score,
          passed,
          reason: critique,
          metadata: {
            editedFilesCount: mem.editedFiles.length,
            missingChecks,
          },
        })
        .catch(() => undefined);
    }

    return {
      evaluated: true,
      score,
      passed: shouldAllowRetry ? false : true,
      critique,
      missingChecks,
    };
  }
}
