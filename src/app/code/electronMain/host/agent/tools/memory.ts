/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";

import { defaultAgentWorkspaceDir } from "../mainAgent/core/hostPaths";
import { addMemory, recallMemories, type MemoryScope } from "../../../memory/memoryStore";
import {
  executeScopedMemoryCommand,
  resolveMemoryVirtualPath,
  type ScopedMemoryCommand,
} from "../../../memory/scopedMemory";
import { registerGuardedTool } from "./toolSafety";

export interface AppMemoryConfig {
   
  cwd?: string;
}

function normalizeScope(value: unknown): MemoryScope {
  return value === "workspace" ? "workspace" : "user";
}

export default function appMemory(config: AppMemoryConfig = {}): ExtensionFactory {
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

    registerGuardedTool(pi, {
      name: "memory",
      label: "Scoped virtual memory",
      description:
        "Inspect, create, edit, insert, delete, or rename Markdown memory files under `/memories/` (user), `/memories/repo/` (workspace), or `/memories/session/` (session).",
      access: "write",
      parameters: {
        type: "object",
        properties: {
          command: {
            type: "string",
            enum: ["view", "create", "str_replace", "insert", "delete", "rename"],
            description: "Memory operation to perform",
          },
          path: { type: "string", description: "Virtual path starting with /memories/" },
          view_range: { type: "array", items: { type: "number" }, description: "Optional [startLine, endLine] for view" },
          file_text: { type: "string", description: "Full content for create" },
          old_str: { type: "string", description: "Exact substring to replace for str_replace" },
          new_str: { type: "string", description: "Replacement text for str_replace" },
          insert_line: { type: "number", description: "0-based line index for insert" },
          insert_text: { type: "string", description: "Text to insert" },
          old_path: { type: "string", description: "Source /memories/ path for rename" },
          new_path: { type: "string", description: "Destination /memories/ path for rename" },
        },
        required: ["command"],
      },
      execute: async (_id, params, _signal, _onUpdate, ctx) => {
        const activeCwd = (ctx as { cwd?: string } | undefined)?.cwd || cwd;
        const sessionId = (ctx as { sessionManager?: { getSessionId?: () => string } } | undefined)
          ?.sessionManager?.getSessionId?.();
        const text = await executeScopedMemoryCommand(
          params as unknown as ScopedMemoryCommand,
          activeCwd,
          sessionId,
        );
        return { content: [{ type: "text", text }], details: { ok: true, command: params.command } };
      },
    });

    registerGuardedTool(pi, {
      name: "memoryResolveUri",
      label: "Resolve memory file path",
      description: "Resolve a `/memories/...` virtual path to its underlying host file path.",
      access: "readonly",
      executionMode: "parallel",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Virtual path starting with /memories/" },
        },
        required: ["path"],
      },
      execute: async (_id, params, _signal, _onUpdate, ctx) => {
        const activeCwd = (ctx as { cwd?: string } | undefined)?.cwd || cwd;
        const sessionId = (ctx as { sessionManager?: { getSessionId?: () => string } } | undefined)
          ?.sessionManager?.getSessionId?.();
        const res = resolveMemoryVirtualPath(String(params.path ?? ""), activeCwd, sessionId);
        return {
          content: [{ type: "text", text: res.absPath }],
          details: { ok: true, ...res },
        };
      },
    });
  };
}
