/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";

import { defaultAgentWorkspaceDir } from "../../host/core/hostPaths";
import { addMemory, recallMemories, type MemoryScope } from "../../../../../code/electronMain/memory/memoryStore";
import {
  executeScopedMemoryCommand,
  resolveMemoryVirtualPath,
  type ScopedMemoryCommand,
} from "../../../../../code/electronMain/memory/scopedMemory";
import { resolveActiveCwd } from "../fs/workspace/paths";
import { registerGuardedTool } from "./toolSafety";

export interface AppMemoryConfig {
  cwd?: string;
}

function normalizeScope(value: unknown): MemoryScope {
  return value === "workspace" ? "workspace" : "user";
}

export default function appMemory(config: AppMemoryConfig = {}): ExtensionFactory {
  const baseCwd = config.cwd ?? defaultAgentWorkspaceDir();
  return (ninsorAgent: ExtensionAPI) => {
    registerGuardedTool(ninsorAgent, {
      name: "memory_save",
      label: "Save memory",
      description:
        "Persist one durable fact or preference about this project or the user. " +
        "Use only when the user says to remember something, or when a preference is stated explicitly. " +
        "Scope: 'user' (across projects) or 'workspace' (this project only).",
      access: "write",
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
      execute: async (_toolCallId, params, _signal, _onUpdate, ctx) => {
        const title = String(params.title ?? "").trim();
        if (!title) throw new Error("memory_save requires 'title'.");
        const activeCwd = resolveActiveCwd(baseCwd, ctx);
        const scope = normalizeScope(params.scope);
        const tags = Array.isArray(params.tags) ? params.tags.map((tag) => String(tag)) : [];
        const entry = await addMemory({
          title,
          body: String(params.body ?? title),
          scope,
          ...(scope === "workspace" ? { cwd: activeCwd } : {}),
          tags,
        });
        return {
          content: [{ type: "text" as const, text: `Remembered (${scope === "workspace" ? "workspace" : "global"}): ${entry.title}` }],
          details: { saved: true, id: entry.id, scope: entry.scope },
        };
      },
    });

    registerGuardedTool(ninsorAgent, {
      name: "memory_recall",
      label: "Recall memories",
      description:
        "Search stored memories (user-level plus this workspace) by keyword. " +
        "Call it before asking the user something they have already told you.",
      access: "readonly",
      executionMode: "parallel",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Keyword(s) to search in title/body/tags" },
          limit: { type: "number", description: "Max hits (default 10, max 50)" },
        },
        required: ["query"],
      },
      execute: async (_toolCallId, params, _signal, _onUpdate, ctx) => {
        const query = String(params.query ?? "").trim();
        if (!query) throw new Error("memory_recall requires 'query'.");
        const activeCwd = resolveActiveCwd(baseCwd, ctx);
        const rawLimit = Number(params.limit ?? 10);
        const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(50, Math.floor(rawLimit))) : 10;
        const hits = await recallMemories({ query, cwd: activeCwd, limit });
        const text = hits.length === 0
          ? "No matching memories."
          : hits.map((hit) => `- [${hit.scope === "workspace" ? "workspace" : "global"}] ${hit.title}: ${hit.body}`).join("\n");
        return { content: [{ type: "text" as const, text }], details: { hits: hits.length } };
      },
    });

    registerGuardedTool(ninsorAgent, {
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
        const activeCwd = resolveActiveCwd(baseCwd, ctx);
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

    registerGuardedTool(ninsorAgent, {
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
        const activeCwd = resolveActiveCwd(baseCwd, ctx);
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
