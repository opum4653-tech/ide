/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from "node:crypto";
import type { BrainOpsStore } from "@app/storage";
import { KnowledgeService, normalizeWorkspaceScope } from "../memory/knowledgeService";
import type { BrainProcessor, ProcessInputArgs } from "../processors/processorTypes";

export interface RecordStrategyOutcomeInput {
  sessionId: string;
  threadId: string;
  runId: string;
  cwd: string;
  taskPrompt: string;
  toolsUsed: readonly string[];
  passed: boolean;
  verificationCmd?: string;
  failureLesson?: string;
}

export interface StrategyPlaybookMatch {
  title: string;
  origin: "verified" | "inferred" | "memory";
  isAntiPattern: boolean;
  guidance: string;
  score: number;
}

export class StrategyPlaybookService {
  constructor(
    private readonly knowledge: KnowledgeService,
    private readonly opsStore?: BrainOpsStore,
  ) {}

  async recordOutcome(input: RecordStrategyOutcomeInput): Promise<{ recorded: boolean; slug?: string }> {
    const cleanPrompt = input.taskPrompt.trim();
    if (cleanPrompt.length < 8) return { recorded: false };

    const toolsSummary = [...new Set(input.toolsUsed)].slice(0, 10).join(" -> ");
    const wsScope = normalizeWorkspaceScope(input.cwd);
    const shortId = createHash("sha1").update(`${wsScope}:${cleanPrompt.slice(0, 120)}:${input.passed}`).digest("hex").slice(0, 10);

    if (input.passed && toolsSummary) {
      const slug = `playbook-win-${shortId}`;
      const body = [
        `Pattern: ${cleanPrompt.slice(0, 220)}`,
        `Effective tool sequence: ${toolsSummary}`,
        ...(input.verificationCmd ? [`Verified with: ${input.verificationCmd}`] : []),
      ].join("\n");

      await this.knowledge.upsertKnowledge({
        scopeKey: wsScope,
        slug,
        title: `Winning Playbook: ${cleanPrompt.slice(0, 64)}`,
        origin: input.verificationCmd ? "verified" : "inferred",
        ...(input.verificationCmd ? { sourceUrl: `app://verification/${encodeURIComponent(input.verificationCmd)}` } : {}),
        confidence: input.verificationCmd ? 0.95 : 0.78,
        body,
        tags: ["playbook", "winning-strategy"],
      });

      if (this.opsStore) {
        await this.opsStore
          .recordScore({
            scorerId: "strategy-playbook",
            runId: input.runId,
            sessionId: input.sessionId,
            threadId: input.threadId,
            score: 1,
            passed: true,
            reason: toolsSummary,
            metadata: { slug, verified: Boolean(input.verificationCmd) },
          })
          .catch(() => undefined);
      }
      return { recorded: true, slug };
    }

    if (!input.passed && input.failureLesson?.trim()) {
      const slug = `playbook-avoid-${shortId}`;
      const body = [
        `Anti-pattern for: ${cleanPrompt.slice(0, 200)}`,
        `Avoid: ${input.failureLesson.trim().slice(0, 320)}`,
        ...(toolsSummary ? [`Attempted tools: ${toolsSummary}`] : []),
      ].join("\n");

      await this.knowledge.upsertKnowledge({
        scopeKey: wsScope,
        slug,
        title: `Anti-Pattern Warning: ${cleanPrompt.slice(0, 60)}`,
        origin: "inferred",
        confidence: 0.8,
        body,
        tags: ["playbook", "anti-pattern"],
      });
      return { recorded: true, slug };
    }

    return { recorded: false };
  }

  recallPlaybooks(cwd: string, taskPrompt: string, limit = 4): StrategyPlaybookMatch[] {
    const clean = taskPrompt.trim();
    if (clean.length < 4) return [];
    const hits = this.knowledge.recallHybrid(["user", normalizeWorkspaceScope(cwd)], clean, limit * 2);
    return hits
      .filter((h) => h.title.includes("Playbook") || h.title.includes("Anti-Pattern") || h.snippet.includes("Effective tool sequence:") || h.snippet.includes("Avoid:"))
      .slice(0, limit)
      .map((h) => ({
        title: h.title,
        origin: h.origin,
        isAntiPattern: h.title.includes("Anti-Pattern") || h.snippet.includes("Avoid:"),
        guidance: h.snippet,
        score: h.score,
      }));
  }
}

export function createPlaybookRecallProcessor(playbooks: StrategyPlaybookService): BrainProcessor {
  return {
    id: "brain-strategy-playbook",
    name: "Winning Playbook & Anti-Pattern Recall",
    async processInput(args: ProcessInputArgs) {
      if (!args.sendSignal) return undefined;
      const lastUser = [...args.messages]
        .reverse()
        .find((m) => (m as { role?: unknown }).role === "user") as { content?: unknown } | undefined;
      const text =
        typeof lastUser?.content === "string"
          ? lastUser.content
          : Array.isArray(lastUser?.content)
            ? lastUser.content
                .map((p) => (p && typeof p === "object" && typeof (p as { text?: unknown }).text === "string" ? (p as { text: string }).text : ""))
                .join(" ")
            : "";

      const matches = playbooks.recallPlaybooks(args.cwd, text, 4);
      if (matches.length === 0) return undefined;

      const lines = ["<strategyPlaybook>"];
      for (const m of matches) {
        const tag = m.isAntiPattern ? "AVOID" : m.origin === "verified" ? "VERIFIED_STRATEGY" : "STRATEGY";
        lines.push(`- [${tag}] ${m.title}: ${m.guidance.replace(/\s+/g, " ").trim()}`);
      }
      lines.push("</strategyPlaybook>");

      const digest = createHash("sha1").update(lines.join("\n")).digest("hex").slice(0, 12);
      await args.sendSignal({
        category: "state",
        tagName: "strategyPlaybook",
        cacheKey: `playbook:${digest}`,
        contents: lines.join("\n"),
      });
      return undefined;
    },
  };
}
