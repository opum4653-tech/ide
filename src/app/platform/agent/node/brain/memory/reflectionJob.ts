/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Letta-inspired `/dream` reflection consolidation across scoped markdown, OM observations, and fixed errors.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { agentHome, type ObservationalMemoryStore } from "@app/storage";
import { product } from "@app/product";
import type { BrainModelInvoker } from "../../providers/modelAdapter";
import { KnowledgeService, normalizeWorkspaceScope, slugifyKnowledgeTitle } from "./knowledgeService";
import type { WorkingMemoryManager } from "./workingMemory";

export interface DreamConsolidationOptions {
  knowledge: KnowledgeService;
  omStore?: ObservationalMemoryStore;
  workingMemory?: WorkingMemoryManager;
  cwd: string;
  threadId?: string;
  sessionId?: string;
  userMemoryRoot?: string;
  modelInvoker?: BrainModelInvoker;
}

export interface DreamConsolidationReport {
  scannedFiles: number;
  consolidatedNodes: number;
  omVectorsIndexed: number;
  deduplicatedSkipped: number;
  nodes: Array<{ slug: string; title: string; origin: "verified" | "inferred" }>;
}

async function gatherScopedMarkdownFiles(rootDir: string): Promise<Array<{ path: string; content: string }>> {
  if (!existsSync(rootDir)) return [];
  const results: Array<{ path: string; content: string }> = [];
  async function walk(dir: string, depth: number): Promise<void> {
    if (depth > 3 || results.length >= 60) return;
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const abs = join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(abs, depth + 1);
      } else if (entry.isFile() && /\.(md|txt)$/i.test(entry.name)) {
        const content = await readFile(abs, "utf8").catch(() => "");
        if (content.trim()) results.push({ path: abs, content: content.slice(0, 6000) });
      }
    }
  }
  await walk(rootDir, 0);
  return results;
}

function summarizeObservationsHeuristically(rawText: string): string[] {
  const bullets = rawText
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-*•\s]+/, "").trim())
    .filter((line) => line.length >= 16 && !line.startsWith("<"));
  return [...new Set(bullets)].slice(0, 8);
}

export async function runMemoryReflectionConsolidation(
  options: DreamConsolidationOptions,
): Promise<DreamConsolidationReport> {
  const report: DreamConsolidationReport = {
    scannedFiles: 0,
    consolidatedNodes: 0,
    omVectorsIndexed: 0,
    deduplicatedSkipped: 0,
    nodes: [],
  };

  const userRoot = options.userMemoryRoot ?? join(agentHome(), "memories");
  const repoRoot = join(options.cwd, product.dataFolderName, "memories");
  const wsScope = normalizeWorkspaceScope(options.cwd);

  const scopes: Array<{ scopeKey: string; files: Array<{ path: string; content: string }> }> = [
    { scopeKey: "user", files: await gatherScopedMarkdownFiles(userRoot) },
    { scopeKey: wsScope, files: await gatherScopedMarkdownFiles(repoRoot) },
  ];

  const seenFingerprints = new Set<string>();

  for (const entry of scopes) {
    for (const file of entry.files) {
      report.scannedFiles += 1;
      const heading = file.content.match(/^#\s+(.+)$/m)?.[1]?.trim() || file.path.split(/[\\/]/).pop() || "Memory Note";
      const normalizedBody = file.content.trim().replace(/\s+/g, " ");
      const fingerprint = createHash("sha1").update(`${entry.scopeKey}:${normalizedBody}`).digest("hex").slice(0, 16);
      if (seenFingerprints.has(fingerprint)) {
        report.deduplicatedSkipped += 1;
        continue;
      }
      seenFingerprints.add(fingerprint);

      const saved = await options.knowledge.upsertKnowledge({
        scopeKey: entry.scopeKey,
        slug: slugifyKnowledgeTitle(heading),
        title: heading,
        origin: "verified",
        sourceUrl: pathToFileURL(file.path).toString(),
        body: file.content.trim(),
        tags: ["dream", "memory-file"],
      });
      report.consolidatedNodes += 1;
      report.nodes.push({ slug: saved.slug, title: saved.title, origin: saved.origin });
    }
  }

  // Index Observational Memory digests & working memory resolved failures
  const threadScope = options.threadId ? `thread:${options.threadId}` : undefined;
  const omHead = threadScope && options.omStore ? options.omStore.getHeadRecord(threadScope) : undefined;
  if (omHead?.activeObservations) {
    await options.knowledge.indexObservationalSummary(wsScope, omHead.recordId, omHead.activeObservations);
    report.omVectorsIndexed += 1;

    const lines = summarizeObservationsHeuristically(omHead.activeObservations);
    if (lines.length > 0) {
      let consolidatedText = lines.map((l) => `- ${l}`).join("\n");
      if (options.modelInvoker) {
        try {
          const distilled = await options.modelInvoker({
            systemPrompt:
              "Consolidate these session engineering observations into concise, reusable facts and failure-avoidance rules. Preserve specific filenames, APIs, and commands.",
            userPrompt: consolidatedText,
          });
          if (distilled?.trim()) consolidatedText = distilled.trim();
        } catch {
          // Offline / model-free fallback stays deterministic
        }
      }
      const slug = `dream-om-${createHash("sha1").update(consolidatedText).digest("hex").slice(0, 10)}`;
      const saved = await options.knowledge.upsertKnowledge({
        scopeKey: wsScope,
        slug,
        title: `Consolidated OM Insights (${options.threadId ?? "session"})`,
        origin: "inferred",
        confidence: 0.78,
        body: consolidatedText,
        tags: ["dream", "observations"],
      });
      await options.knowledge.indexReflectionSummary(wsScope, saved.nodeId, consolidatedText, {
        threadId: options.threadId,
      });
      report.consolidatedNodes += 1;
      report.nodes.push({ slug: saved.slug, title: saved.title, origin: saved.origin });
    }
  }

  if (options.threadId && options.workingMemory) {
    const wm = options.workingMemory.get(options.threadId);
    if (wm.recentFailures.length > 0 || wm.notes.length > 0) {
      const failureLines = wm.recentFailures.map((f) => `Avoided/fixed error in ${f.tool}: ${f.summary}`);
      const noteLines = wm.notes.slice(-6);
      const digest = [...failureLines, ...noteLines].join("\n");
      const slug = `dream-wm-${createHash("sha1").update(digest).digest("hex").slice(0, 10)}`;
      const saved = await options.knowledge.upsertKnowledge({
        scopeKey: wsScope,
        slug,
        title: `Session Lessons & Working Notes`,
        origin: "inferred",
        confidence: 0.75,
        body: digest,
        tags: ["dream", "lessons"],
      });
      report.consolidatedNodes += 1;
      report.nodes.push({ slug: saved.slug, title: saved.title, origin: saved.origin });
    }
  }

  return report;
}
