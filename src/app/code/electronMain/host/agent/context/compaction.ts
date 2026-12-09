/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { product } from "@app/product";
import { BackgroundSummarizer, buildStructuredCompactionPrompt } from "./backgroundSummarizer";
import { formatWorkingMemoryBlock } from "./sessionTracker";
import { runBoundedCompaction, shouldSkipRedundantCompaction } from "../brain/memory/compactionWatchdog";

const summarizers = new Map<string, BackgroundSummarizer>();

export function getBackgroundSummarizer(cwd: string, sessionId?: string): BackgroundSummarizer {
  const key = `${cwd || "."}::${sessionId || "default"}`;
  let entry = summarizers.get(key);
  if (!entry) {
    entry = new BackgroundSummarizer();
    summarizers.set(key, entry);
  }
  return entry;
}

export function clearBackgroundSummarizers(): void {
  summarizers.clear();
}

export function registerSmartCompaction(pi: ExtensionAPI, baseCwd: string): void {
  pi.on("session_before_compact", async (event, ctx) => {
    const activeCwd = (ctx as { cwd?: string } | undefined)?.cwd || baseCwd;
    const sessionId = (ctx as { sessionManager?: { getSessionId?: () => string } } | undefined)?.sessionManager?.getSessionId?.();
    const scopeKey = `thread:${sessionId || "default"}`;
    if (shouldSkipRedundantCompaction(scopeKey)) {
      return undefined;
    }
    const summarizer = getBackgroundSummarizer(activeCwd, sessionId);
    const ev = event as { preparation?: { customInstructions?: string } };
    const workflowDir = join(activeCwd, product.dataFolderName, "workflow");
    const fragments: string[] = [];

    if (summarizer.state === "InProgress") {
      await runBoundedCompaction(() => summarizer.waitForCompletion(), {
        scopeKey,
        timeoutMs: 12_000,
      });
    }
    const backgroundReady = summarizer.consumeAndReset();
    if (backgroundReady?.summary) {
      fragments.push(`<backgroundSummary>\n${backgroundReady.summary}\n</backgroundSummary>`);
    }

    const memoryBlock = formatWorkingMemoryBlock(activeCwd);
    if (memoryBlock) {
      fragments.push(memoryBlock);
    }
    for (const file of ["planMeta.json", "tasks.json", "pins.json"]) {
      const p = join(workflowDir, file);
      if (!existsSync(p)) continue;
      const body = await readFile(p, "utf8").catch(() => "");
      if (body.trim()) fragments.push(`[${file}]\n${body.slice(0, 1500)}`);
    }
    const structuredInstructions = buildStructuredCompactionPrompt(fragments);
    if (ev.preparation) {
      const existing = ev.preparation.customInstructions ? `${ev.preparation.customInstructions}\n\n` : "";
      ev.preparation.customInstructions = `${existing}${structuredInstructions}`;
    }
    return undefined;
  });
}
