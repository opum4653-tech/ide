/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from "node:crypto";
import type { BrainProcessor, ProcessInputArgs } from "../processors/processorTypes";
import { KnowledgeService, normalizeWorkspaceScope } from "./knowledgeService";

function extractLastUserText(args: ProcessInputArgs): string {
  for (let i = args.messages.length - 1; i >= 0; i -= 1) {
    const msg = args.messages[i] as { role?: unknown; content?: unknown } | undefined;
    if (msg?.role !== "user") continue;
    if (typeof msg.content === "string") return msg.content;
    if (Array.isArray(msg.content)) {
      return msg.content
        .map((part) => (part && typeof part === "object" && typeof (part as { text?: unknown }).text === "string" ? (part as { text: string }).text : ""))
        .join(" ")
        .trim();
    }
  }
  return "";
}

export function createSemanticRecallProcessor(knowledgeService: KnowledgeService): BrainProcessor {
  return {
    id: "brain-semantic-recall",
    name: "Scoped Semantic & Provenance Knowledge Recall",
    async processInput(args: ProcessInputArgs) {
      if (!args.sendSignal) return undefined;
      const query = extractLastUserText(args).trim();
      if (query.length < 4) return undefined;

      const scopes = ["user", normalizeWorkspaceScope(args.cwd)];
      const hits = knowledgeService.recallHybrid(scopes, query, 6);
      if (hits.length === 0) return undefined;

      const xml = knowledgeService.formatRecalledXml(hits);
      if (!xml) return undefined;

      const digest = createHash("sha1").update(xml).digest("hex").slice(0, 12);
      await args.sendSignal({
        category: "state",
        tagName: "recalledKnowledge",
        cacheKey: `recalled-knowledge:${digest}`,
        contents: xml,
      });
      return undefined;
    },
  };
}
