/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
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
  promptTokens: number;
  contextWindow?: number;
}): boolean {
  const windowSize = opts.contextWindow && opts.contextWindow > 0 ? opts.contextWindow : DEFAULT_CONTEXT_WINDOW;
  if (opts.promptTokens <= 0) return false;
  const ratio = opts.promptTokens / windowSize;
  if (ratio < BG_SUMMARIZE_TRIGGER_RATIO) return false;

  const summarizer = getBackgroundSummarizer(opts.cwd);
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

export async function awaitPreparedCompactionDigest(cwd: string): Promise<string | undefined> {
  const summarizer = getBackgroundSummarizer(cwd);
  await summarizer.waitForCompletion().catch(() => undefined);
  return summarizer.consumeAndReset()?.summary;
}

export function registerCompactionTrigger(pi: ExtensionAPI, baseCwd: string): void {
  pi.on("message_end", (event, ctx) => {
    const msg = (event as { message?: { usage?: { input?: number; promptTokens?: number; totalTokens?: number } } }).message;
    const promptTokens = msg?.usage?.promptTokens ?? msg?.usage?.input ?? msg?.usage?.totalTokens ?? 0;
    const modelInfo = (ctx as { getModel?: () => { contextWindow?: number } | undefined } | undefined)?.getModel?.();
    maybeTriggerBackgroundCompaction({
      cwd: baseCwd,
      promptTokens,
      contextWindow: modelInfo?.contextWindow,
    });
  });

  // Mirror Copilot agentIntent: await prepared BackgroundSummarizer digest on compaction / 95%+
  const subscribe = pi.on as unknown as (eventName: string, handler: () => Promise<unknown>) => void;
  subscribe("session_before_compact", async () => {
    const summary = await awaitPreparedCompactionDigest(baseCwd);
    return summary ? { summary } : undefined;
  });
}
