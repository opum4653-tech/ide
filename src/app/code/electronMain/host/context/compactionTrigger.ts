/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { getAgentRuntimeConfig } from "../../../../platform/agent/node/host/core/agentRuntimeConfig";
import { getBackgroundSummarizer } from "./compaction";
import { formatWorkingMemoryBlock, getWorkingMemorySnapshot } from "./sessionTracker";

const DEFAULT_CONTEXT_WINDOW = 128_000;
const BG_SUMMARIZE_TRIGGER_RATIO = 0.80;

export function buildLocalContinuationDigest(cwd: string, promptTokens: number, contextWindow: number): string {
  const pct = Math.round((promptTokens / Math.max(1, contextWindow)) * 100);
  const mem = getWorkingMemorySnapshot(cwd);
  const block = formatWorkingMemoryBlock(cwd);
  const lines = [
    `Context utilization reached ${pct}% (${promptTokens}/${contextWindow} tokens).`,
    block || "No modified files or recorded verifications yet in this turn.",
  ];
  if (mem.recentFailures.length > 0) {
    lines.push(
      `Pending unresolved errors: ${mem.recentFailures.map((f) => `${f.tool}: ${f.summary}`).join(" | ")}`,
    );
  }
  return lines.join("\n");
}

/**
 * Mirrors VS Code Copilot Chat's dual-threshold background compaction trigger (`agentIntent.ts`):
 * when prompt token usage hits >= 80% of contextWindow, kicks off BackgroundSummarizer without
 * blocking the foreground turn so compaction at 95%+ has a prepared handoff ready.
 */
export function maybeTriggerBackgroundCompaction(opts: {
  cwd: string;
  sessionId?: string;
  promptTokens: number;
  contextWindow?: number;
}): boolean {
  const windowSize = opts.contextWindow && opts.contextWindow > 0 ? opts.contextWindow : DEFAULT_CONTEXT_WINDOW;
  if (opts.promptTokens <= 0) return false;
  const threshold = getAgentRuntimeConfig().compactionThreshold;
  if (threshold === "off") return false;
  const triggerRatio = Number(threshold) / 100 || BG_SUMMARIZE_TRIGGER_RATIO;
  const ratio = opts.promptTokens / windowSize;
  if (ratio < triggerRatio) return false;

  const summarizer = getBackgroundSummarizer(opts.cwd, opts.sessionId);
  if (summarizer.state !== "Idle" && summarizer.state !== "Failed") {
    return false;
  }

  summarizer.start(async () => ({
    summary: buildLocalContinuationDigest(opts.cwd, opts.promptTokens, windowSize),
    tokenUsage: opts.promptTokens,
    completedAt: Date.now(),
  }));
  return true;
}

export async function awaitPreparedCompactionDigest(cwd: string, sessionId?: string): Promise<string | undefined> {
  const summarizer = getBackgroundSummarizer(cwd, sessionId);
  await summarizer.waitForCompletion().catch(() => undefined);
  return summarizer.consumeAndReset()?.summary;
}

export function registerCompactionTrigger(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  ninsorAgent.on("message_end", (event, ctx) => {
    const activeCwd = (ctx as { cwd?: string } | undefined)?.cwd || baseCwd;
    const sessionId = (ctx as { sessionManager?: { getSessionId?: () => string } } | undefined)?.sessionManager?.getSessionId?.();
    const msg = (event as { message?: { usage?: { input?: number; promptTokens?: number; totalTokens?: number } } }).message;
    const promptTokens = msg?.usage?.promptTokens ?? msg?.usage?.input ?? msg?.usage?.totalTokens ?? 0;
    const modelInfo = (ctx as { getModel?: () => { contextWindow?: number } | undefined } | undefined)?.getModel?.();
    maybeTriggerBackgroundCompaction({
      cwd: activeCwd,
      sessionId,
      promptTokens,
      contextWindow: modelInfo?.contextWindow,
    });
  });
}
