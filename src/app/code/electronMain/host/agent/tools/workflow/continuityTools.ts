/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from ByteDance DeerFlow (`deerflow/agents/task_continuity/tools.py`):
 *  Copyright (c) 2025 ByteDance Ltd. and/or its affiliates — MIT License.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { casdoorAuth } from "../../../../casdoor/casdoorAuth";
import { getBrainController } from "../../brain";
import { registerGuardedTool } from "../toolSafety";

export function registerContinuityTools(pi: ExtensionAPI, baseCwd?: string): void {
  registerGuardedTool(pi, {
    name: "taskNote",
    label: "Task Working Note",
    description:
      "Save, update, or delete (pass empty content) a compact working note (max 8 keys, 750 chars each) that survives context compaction.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        key: { type: "string", description: "Note key (alphanumeric, '.', '_', ':', '-')" },
        content: { type: "string", description: "Note content (empty string deletes the key)" },
        sourceIds: {
          type: "array",
          items: { type: "string" },
          description: "Optional source IDs returned by historySearch (max 4)",
        },
      },
      required: ["key", "content"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const controller = getBrainController();
      if (!controller) {
        return {
          content: [{ type: "text", text: JSON.stringify({ error: "brain_unavailable" }) }],
          details: { ok: false },
        };
      }
      const sessionId = (ctx as { sessionId?: string } | undefined)?.sessionId ?? "default";
      const tenantId =
        (ctx as { tenantId?: string } | undefined)?.tenantId ??
        casdoorAuth.status().tenantContext.activeTenantId ??
        undefined;
      const key = String(params.key ?? "").trim();
      const content = String(params.content ?? "");
      const sourceIds = Array.isArray(params.sourceIds) ? params.sourceIds.map(String) : [];
      const res = controller.taskNotes.upsertNote(sessionId, key, content, sourceIds, {
        tenantId,
        workspaceScope: baseCwd,
      });
      return {
        content: [{ type: "text", text: JSON.stringify(res) }],
        details: { ok: res.ok },
      };
    },
  });

  registerGuardedTool(pi, {
    name: "historySearch",
    label: "Search Task History",
    description:
      "Search active and compacted conversation history by keywords. Returns stable sourceIds and 600-char excerpts.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Search keywords" },
        role: { type: "string", enum: ["user", "assistant", "tool"], description: "Optional role filter" },
        order: { type: "string", enum: ["relevance", "latest"], description: "Sort order (default relevance)" },
      },
      required: ["query"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const controller = getBrainController();
      if (!controller) {
        return {
          content: [{ type: "text", text: JSON.stringify({ results: [], error: "brain_unavailable" }) }],
          details: { ok: false },
        };
      }
      const sessionId = (ctx as { sessionId?: string } | undefined)?.sessionId ?? "default";
      const query = String(params.query ?? "");
      const role =
        params.role === "user" || params.role === "assistant" || params.role === "tool"
          ? params.role
          : undefined;
      const order = params.order === "latest" ? "latest" : "relevance";
      const results = controller.historyArchive.search(sessionId, query, { role, order });
      return {
        content: [{ type: "text", text: JSON.stringify({ results }) }],
        details: { ok: true, count: results.length },
      };
    },
  });

  registerGuardedTool(pi, {
    name: "historyRead",
    label: "Read History Source",
    description: "Read one historical entry by sourceId in 4000-character pages.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        sourceId: { type: "string", description: "Exact sourceId from historySearch" },
        offset: { type: "number", description: "Character offset (default 0)" },
      },
      required: ["sourceId"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const controller = getBrainController();
      if (!controller) {
        return {
          content: [{ type: "text", text: JSON.stringify({ error: "brain_unavailable" }) }],
          details: { ok: false },
        };
      }
      const sessionId = (ctx as { sessionId?: string } | undefined)?.sessionId ?? "default";
      const sourceId = String(params.sourceId ?? "");
      const offset = typeof params.offset === "number" && Number.isFinite(params.offset) ? Math.max(0, Math.floor(params.offset)) : 0;
      const res = controller.historyArchive.readSource(sessionId, sourceId, offset);
      return {
        content: [{ type: "text", text: JSON.stringify(res) }],
        details: { ok: res.found },
      };
    },
  });
}
