/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from OpenHands (`software-agent-sdk` StuckDetector patterns):
 *  Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { createHash } from "node:crypto";
import type { DurableGoalStore } from "../goal/goalStore";
import { recordBrainEvent } from "../observability/spanTracer";
import type { TaskGraphStore } from "../workflows/taskGraph";
import type { BrainProcessor, ProcessInputArgs, ProcessInputStepArgs, ProcessOutputStepArgs } from "./processorTypes";

export type StuckDetectionMode =
  | "repeating_action"
  | "repeating_error"
  | "alternation_oscillation"
  | "monologue_loop"
  | "context_overflow_thrash";

export interface StuckDetectionResult {
  stuck: boolean;
  mode?: StuckDetectionMode;
  reason?: string;
  guidance?: string;
}

export interface StepObservation {
  actionSignatures: string[];
  errorSignatures: string[];
  assistantText: string;
  toolCallCount: number;
  overflowError: boolean;
}

interface ThreadStuckHistory {
  steps: StepObservation[];
  lastAnalyzedMsgCount: number;
}

const MAX_HISTORY_STEPS = 24;
const CONTEXT_OVERFLOW_RE =
  /(context[_\s-]*(?:length|window|limit)|maximum\s+context|prompt\s+is\s+too\s+long|too\s+many\s+tokens|max_tokens.*exceeded|request\s+entity\s+too\s+large|\b413\b)/i;

function stableHash(input: unknown): string {
  return createHash("sha1").update(JSON.stringify(input)).digest("hex").slice(0, 12);
}

function normalizeErrorSignature(text: string): string {
  const collapsed = text
    .toLowerCase()
    .replace(/\bline\s+\d+(?::\d+)?/g, "line #")
    .replace(/:\d+:\d+/g, ":#:#")
    .replace(/\b\d{4,}\b/g, "#")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
  return collapsed ? stableHash(collapsed) : "";
}

function normalizeTextFingerprint(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
}

export function extractAssistantText(msg: AgentMessage | undefined): string {
  if (!msg || typeof msg !== "object") return "";
  const rec = msg as { role?: unknown; content?: unknown };
  if (rec.role !== "assistant") return "";
  if (typeof rec.content === "string") return rec.content;
  if (!Array.isArray(rec.content)) return "";
  return rec.content
    .filter(
      (part): part is { type: "text"; text: string } =>
        Boolean(part && typeof part === "object" && (part as { type?: unknown }).type === "text" && typeof (part as { text?: unknown }).text === "string"),
    )
    .map((p) => p.text)
    .join("");
}

export function extractToolActionSignatures(msg: AgentMessage | undefined): string[] {
  if (!msg || typeof msg !== "object") return [];
  const rec = msg as { role?: unknown; content?: unknown };
  if (!Array.isArray(rec.content)) return [];
  const sigs: string[] = [];
  for (const part of rec.content) {
    if (!part || typeof part !== "object") continue;
    const p = part as { type?: unknown; name?: unknown; arguments?: unknown; input?: unknown };
    if (p.type === "toolCall" || p.type === "toolUse" || p.type === "tool-call") {
      const name = typeof p.name === "string" ? p.name : "unknown";
      const args = p.arguments ?? p.input ?? {};
      sigs.push(`${name}:${stableHash(args)}`);
    }
  }
  return sigs;
}

export function analyzeStuckSteps(
  steps: readonly StepObservation[],
  options: { hasPendingWork?: boolean } = {},
): StuckDetectionResult {
  if (steps.length < 2) return { stuck: false };

  // 1. Context-overflow thrashing (>= 2 overflow errors inside the run)
  const overflowCount = steps.filter((s) => s.overflowError).length;
  if (overflowCount >= 2) {
    return {
      stuck: true,
      mode: "context_overflow_thrash",
      reason: `Detected ${overflowCount} repeated context-window overflow errors without narrowing context.`,
      guidance:
        "Context-overflow loop detected. Run `ctxCompact` immediately, avoid reading full files or pasting large outputs, and inspect only targeted line ranges (`read` start/end) or `codebaseSearch`.",
    };
  }

  // 2. Repeating identical tool action (>= 4 identical action signatures in recent window)
  const flatActions = steps.flatMap((s) => s.actionSignatures).slice(-12);
  const actionCounts = new Map<string, number>();
  for (const sig of flatActions) {
    const count = (actionCounts.get(sig) ?? 0) + 1;
    actionCounts.set(sig, count);
    if (count >= 4) {
      return {
        stuck: true,
        mode: "repeating_action",
        reason: `Identical tool action repeated ${count} times across recent steps (${sig.split(":")[0]}).`,
        guidance:
          "You repeated the exact same tool call multiple times. Stop repeating identical arguments; verify actual workspace files with `ls`/`find`/`read` or pivot to a different solution path.",
      };
    }
  }

  // 3. Repeating identical tool/runtime errors (>= 3 trailing steps hitting same error signature)
  const recentErrors = steps.slice(-4).map((s) => s.errorSignatures[0] ?? "");
  const lastErr = recentErrors.at(-1);
  if (lastErr && recentErrors.filter((e) => e === lastErr).length >= 3) {
    return {
      stuck: true,
      mode: "repeating_error",
      reason: "The agent hit the exact same tool/execution error 3 times across recent steps.",
      guidance:
        "The same error has repeated 3 times. Inspect the root cause in source/config (`astTypecheck`, `read` full context, or `taskManage(action=\"check\")`) instead of retrying the failing command verbatim.",
    };
  }

  // 4. Alternation oscillation (A -> B -> A -> B -> A -> B)
  if (flatActions.length >= 6) {
    const tail = flatActions.slice(-6);
    const a = tail[0];
    const b = tail[1];
    if (a && b && a !== b && tail[2] === a && tail[3] === b && tail[4] === a && tail[5] === b) {
      return {
        stuck: true,
        mode: "alternation_oscillation",
        reason: `Agent is oscillating in an A <-> B loop (${a.split(":")[0]} <-> ${b.split(":")[0]}).`,
        guidance:
          "Alternation loop detected between two repeating actions. Re-evaluate the objective via `taskManage(action=\"check\")` and choose a direct fix rather than toggling back and forth.",
      };
    }
  }

  // 5. Monologue loop (>= 4 consecutive zero-tool assistant steps while work remains incomplete or phrasing repeats)
  if (steps.length >= 4) {
    const tail4 = steps.slice(-4);
    const allZeroTools = tail4.every((s) => s.toolCallCount === 0 && s.actionSignatures.length === 0 && s.assistantText.trim().length > 0);
    if (allZeroTools) {
      const fps = tail4.map((s) => normalizeTextFingerprint(s.assistantText));
      const uniqueFps = new Set(fps.filter(Boolean));
      const repetitiveText = uniqueFps.size <= 2;
      if (options.hasPendingWork || repetitiveText) {
        return {
          stuck: true,
          mode: "monologue_loop",
          reason: "Detected 4 consecutive zero-tool assistant turns producing monologue while work/objective remains open.",
          guidance:
            "Stop narrating plans without executing tool calls. Immediately invoke the concrete read/edit/test/task tool required for the next step (or finish concisely if everything is already verified).",
        };
      }
    }
  }

  return { stuck: false };
}

export interface StuckNoticeEvent {
  sessionId: string;
  threadId: string;
  mode: StuckDetectionMode;
  reason: string;
  retrying: boolean;
}

export interface StuckDetectorDependencies {
  goalStore?: DurableGoalStore;
  taskGraph?: TaskGraphStore;
  /** Told the host about every stuck trigger so the user sees a notice in the chat. */
  onStuck?: (event: StuckNoticeEvent) => void;
}

export function createStuckDetectorProcessor(deps: StuckDetectorDependencies = {}): BrainProcessor & {
  resetThread: (threadId: string) => void;
} {
  const histories = new Map<string, ThreadStuckHistory>();

  const ensureHistory = (threadId: string): ThreadStuckHistory => {
    let entry = histories.get(threadId);
    if (!entry) {
      entry = { steps: [], lastAnalyzedMsgCount: 0 };
      histories.set(threadId, entry);
    }
    return entry;
  };

  return {
    id: "stuck-detector",
    name: "5-Mode Stuck & Monologue Detector",
    resetThread(threadId: string) {
      histories.delete(threadId);
    },
    async processInput(args: ProcessInputArgs) {
      if (
        args.retryCount === 0 &&
        !args.prompt.startsWith("Self-critic check flagged") &&
        !args.prompt.startsWith("Continue objective.")
      ) {
        histories.delete(args.threadId);
      }
      return undefined;
    },
    async processInputStep(args: ProcessInputStepArgs) {
      const history = ensureHistory(args.threadId);
      // Capture newly appended toolResult errors / overflow hints since last step inspection
      if (args.messages.length > history.lastAnalyzedMsgCount) {
        const recentSlice = args.messages.slice(history.lastAnalyzedMsgCount);
        history.lastAnalyzedMsgCount = args.messages.length;
        const lastStep = history.steps.at(-1);
        if (lastStep) {
          for (const msg of recentSlice) {
            const m = msg as { role?: unknown; isError?: unknown; content?: unknown } | undefined;
            if (!m || m.role !== "toolResult") continue;
            const rawText = Array.isArray(m.content)
              ? m.content
                  .map((p) => (p && typeof p === "object" && "text" in p && typeof (p as { text?: unknown }).text === "string" ? (p as { text: string }).text : ""))
                  .join("\n")
              : typeof m.content === "string"
                ? m.content
                : "";
            if (m.isError) {
              if (CONTEXT_OVERFLOW_RE.test(rawText)) {
                lastStep.overflowError = true;
              }
              const errSig = normalizeErrorSignature(rawText);
              if (errSig) lastStep.errorSignatures.push(errSig);
            }
          }
        }
      }
      return undefined;
    },
    async processOutputStep(args: ProcessOutputStepArgs) {
      const history = ensureHistory(args.threadId);
      const assistantRec = args.assistantMessage as { errorMessage?: unknown; stopReason?: unknown } | undefined;
      const errMsg = typeof assistantRec?.errorMessage === "string" ? assistantRec.errorMessage : "";
      const assistantText = extractAssistantText(args.assistantMessage);
      const actionSignatures = extractToolActionSignatures(args.assistantMessage);
      const overflowError = Boolean(errMsg) && CONTEXT_OVERFLOW_RE.test(errMsg);
      const errorSignatures = errMsg ? [normalizeErrorSignature(errMsg)].filter(Boolean) : [];

      history.steps.push({
        actionSignatures,
        errorSignatures,
        assistantText,
        toolCallCount: args.toolResultCount,
        overflowError,
      });
      if (history.steps.length > MAX_HISTORY_STEPS) {
        history.steps.shift();
      }

      const activeGoal = deps.goalStore?.getObjective(args.threadId)?.status === "active";
      const hasIncompleteTasks = Boolean(deps.taskGraph && deps.taskGraph.checkTasks(args.threadId).summary.incomplete > 0);
      const result = analyzeStuckSteps(history.steps, {
        hasPendingWork: activeGoal || hasIncompleteTasks,
      });

      if (!result.stuck) return undefined;

      recordBrainEvent("warn", `StuckDetector triggered (${result.mode})`, {
        sessionId: args.sessionId,
        data: {
          mode: result.mode,
          reason: result.reason,
        },
      });

      deps.onStuck?.({
        sessionId: args.sessionId,
        threadId: args.threadId,
        mode: result.mode ?? "repeating_action",
        reason: result.reason ?? "Stuck pattern detected.",
        retrying: args.retryCount < 2,
      });

      if (args.signalLane && result.guidance) {
        await args.signalLane.sendSignal({
          threadId: args.threadId,
          category: "reactive",
          transient: true,
          tagName: "stuckRecoveryGuidance",
          attributes: { mode: result.mode ?? "unknown" },
          contents: result.guidance,
        });
      }

      // Bounded retries: retry twice, then stop the run with a hard abort so loops cannot continue.
      args.abort(result.reason ?? `Stuck pattern detected: ${result.mode}`, {
        retry: args.retryCount < 2,
        metadata: { stuckMode: result.mode },
      });
      return undefined;
    },
  };
}
