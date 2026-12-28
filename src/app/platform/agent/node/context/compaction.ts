/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { brainDir } from "@app/storage";
import { product } from "@app/product";
import { BackgroundSummarizer, buildStructuredCompactionPrompt } from "./backgroundSummarizer";
import { formatWorkingMemoryBlock } from "./sessionTracker";
import { readCanonicalWorkspacePins } from "../brain/memory/contextPin";
import { runBoundedCompaction, runScaledCompaction, shouldSkipRedundantCompaction } from "../brain/memory/compactionWatchdog";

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

export async function buildScaledCompactionFragments(
  fragments: readonly string[],
  maxTotalChars = 12_000,
): Promise<string> {
  const nonEmpty = fragments.map((f) => f.trim()).filter(Boolean);
  if (nonEmpty.length === 0) return buildStructuredCompactionPrompt([]);
  const scaled = await runScaledCompaction(
    async (budgetChars) => {
      const perFrag = Math.max(300, Math.floor(budgetChars / nonEmpty.length));
      const joined = buildStructuredCompactionPrompt(
        nonEmpty.map((f) => (f.length > perFrag ? `${f.slice(0, perFrag)}\n...[truncated for compaction budget]` : f)),
      );
      if (joined.length > budgetChars + 2_000) {
        throw new Error(`Compaction prompt exceeds ${budgetChars} budget`);
      }
      return joined;
    },
    { initialMaxChars: maxTotalChars, scalingFactor: 0.8, maxRetries: 4 },
  );
  return scaled.value ?? buildStructuredCompactionPrompt(nonEmpty.map((f) => f.slice(0, 800)));
}

export function registerSmartCompaction(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  ninsorAgent.on("session_before_compact", async (event, ctx) => {
    const activeCwd = (ctx as { cwd?: string } | undefined)?.cwd || baseCwd;
    const sessionId = (ctx as { sessionManager?: { getSessionId?: () => string } } | undefined)?.sessionManager?.getSessionId?.();
    const scopeKey = `thread:${sessionId || "default"}`;
    if (shouldSkipRedundantCompaction(scopeKey)) {
      return undefined;
    }
    const summarizer = getBackgroundSummarizer(activeCwd, sessionId);
    const ev = event as { preparation?: { customInstructions?: string } };
    const sessionBrain = sessionId ? brainDir(sessionId) : null;
    const legacyWorkflowDir = join(activeCwd, product.dataFolderName, "workflow");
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
    for (const file of ["implementation_plan.md", "planMeta.json", "task.md", "walkthrough.md"]) {
      const p = sessionBrain ? join(sessionBrain, file) : "";
      if (!p || !existsSync(p)) continue;
      const body = await readFile(p, "utf8").catch(() => "");
      if (body.trim()) fragments.push(`[brain/${file}]\n${body.slice(0, 1500)}`);
    }
    const pins = readCanonicalWorkspacePins(activeCwd);
    if (pins.length > 0) {
      fragments.push(`[pins]\n${JSON.stringify(pins).slice(0, 1500)}`);
    } else if (existsSync(join(legacyWorkflowDir, "pins.json"))) {
      const body = await readFile(join(legacyWorkflowDir, "pins.json"), "utf8").catch(() => "");
      if (body.trim()) fragments.push(`[pins.json]\n${body.slice(0, 1500)}`);
    }
    const structuredInstructions = await buildScaledCompactionFragments(fragments);
    if (ev.preparation) {
      const existing = ev.preparation.customInstructions ? `${ev.preparation.customInstructions}\n\n` : "";
      ev.preparation.customInstructions = `${existing}${structuredInstructions}`;
    }
    return undefined;
  });
}
