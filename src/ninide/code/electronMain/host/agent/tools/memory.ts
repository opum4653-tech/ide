/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";

import { defaultAgentWorkspaceDir } from "../mainAgent/core/hostPaths";
import { addMemory, recallMemories, type MemoryScope } from "../../../memory/memoryStore";

export interface NinIDEMemoryConfig {
   
  cwd?: string;
}

function normalizeScope(value: unknown): MemoryScope {
  return value === "workspace" ? "workspace" : "user";
}

export default function ninIDEMemory(config: NinIDEMemoryConfig = {}): ExtensionFactory {
  const cwd = config.cwd ?? defaultAgentWorkspaceDir();
  return (pi: ExtensionAPI) => {
    const api = pi as unknown as {
      registerTool?: (def: unknown) => void;
    };
    if (typeof api.registerTool !== "function") return;

    api.registerTool({
      name: "memory_save",
      label: "Save memory",
      description:
        "Persist one durable fact/preference/preference about this project or the user. " +
        "Use only when the user says to remember something, or when a preference is stated explicitly. " +
        "Scope: 'user' (across projects) or 'workspace' (this project only).",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "Short title, e.g. 'Prefers concise replies'" },
          body: { type: "string", description: "The detail to remember" },
          scope: { type: "string", description: "'user' (default) or 'workspace'" },
          tags: { type: "array", items: { type: "string" }, description: "Optional tags" },
        },
        required: ["title"],
      },
      execute: async (_toolCallId: string, params: unknown) => {
        const input = (params ?? {}) as { title?: unknown; body?: unknown; scope?: unknown; tags?: unknown };
        const title = String(input.title ?? "").trim();
        if (!title) return { content: [{ type: "text" as const, text: "memory_save requires title" }], details: { saved: false } };
        const scope = normalizeScope(input.scope);
        const tags = Array.isArray(input.tags) ? input.tags.map((tag) => String(tag)) : [];
        const entry = await addMemory({
          title,
          body: String(input.body ?? title),
          scope,
          ...(scope === "workspace" ? { cwd } : {}),
          tags,
        });
        return {
          content: [{ type: "text" as const, text: `Remembered (${scope === "workspace" ? "workspace" : "global"}): ${entry.title}` }],
          details: { saved: true, id: entry.id, scope: entry.scope },
        };
      },
    });

    api.registerTool({
      name: "memory_recall",
      label: "Recall memories",
      description:
        "Search stored memories (user-level plus this workspace) by keyword. " +
        "Call it before asking the user something they have already told you.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Keyword(s) to search in title/body/tags" },
          limit: { type: "number", description: "Max hits (default 10)" },
        },
        required: ["query"],
      },
      execute: async (_toolCallId: string, params: unknown) => {
        const input = (params ?? {}) as { query?: unknown; limit?: unknown };
        const query = String(input.query ?? "").trim();
        if (!query) return { content: [{ type: "text" as const, text: "memory_recall requires query" }], details: { hits: 0 } };
        const hits = await recallMemories({ query, cwd, limit: Number(input.limit ?? 10) });
        const text = hits.length === 0
          ? "No matching memories."
          : hits.map((hit) => `- [${hit.scope === "workspace" ? "workspace" : "global"}] ${hit.title}: ${hit.body}`).join("\n");
        return { content: [{ type: "text" as const, text }], details: { hits: hits.length } };
      },
    });
  };
}
