/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from ByteDance DeerFlow (`deerflow/agents/task_continuity/tools.py`):
 *  Copyright (c) 2025 ByteDance Ltd. and/or its affiliates — MIT License.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { existsSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { casdoorAuth } from "../../../../../../src/app/code/electronMain/casdoor/casdoorAuth";
import { createWorkerCasdoorAuthAdapter, getWorkerMainBridge } from "../../../../../../src/app/code/electronMain/agentSlot/workerBridge";
import { getBrainController } from "../../../../brain/src";
import { computeContextBreakdown, readCanonicalWorkspacePins } from "../../../../brain/src/memory/contextPin";
import { getAgentRuntimeConfig } from "../../../../main/src/core/agentRuntimeConfig";
import { piSessionDir } from "../../../../main/src/core/hostPaths";
import { isWithinRoot, resolveActiveCwd } from "../../fs/workspace/paths";
import { scrubSecretsFromText } from "../../guard/security/secretScrubber";
import { registerGuardedTool } from "../../common/toolSafety";

function resolveSessionId(ctx: unknown): string {
  const rec = ctx as { sessionManager?: { getSessionId?: () => string }; sessionId?: string } | undefined;
  const id = rec?.sessionManager?.getSessionId?.() ?? rec?.sessionId;
  return typeof id === "string" && id.trim() ? id.trim() : "default";
}

export function registerContinuityTools(pi: ExtensionAPI, baseCwd = ""): void {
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
          isError: true,
          details: { ok: false },
        };
      }
      const sessionId = resolveSessionId(ctx);
      const bridge = getWorkerMainBridge();
      const tenantId =
        (ctx as { tenantId?: string } | undefined)?.tenantId ??
        (bridge ? createWorkerCasdoorAuthAdapter(bridge) : casdoorAuth).status().tenantContext.activeTenantId ??
        undefined;
      const key = String(params.key ?? "").trim();
      const content = String(params.content ?? "");
      const sourceIds = Array.isArray(params.sourceIds) ? params.sourceIds.map(String) : [];
      const res = controller.taskNotes.upsertNote(sessionId, key, content, sourceIds, {
        tenantId,
        workspaceScope: resolveActiveCwd(baseCwd, ctx),
      });
      return {
        content: [{ type: "text", text: JSON.stringify(res) }],
        isError: !res.ok,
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
          isError: true,
          details: { ok: false },
        };
      }
      const sessionId = resolveSessionId(ctx);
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
          isError: true,
          details: { ok: false },
        };
      }
      const sessionId = resolveSessionId(ctx);
      const sourceId = String(params.sourceId ?? "");
      const offset = typeof params.offset === "number" && Number.isFinite(params.offset) ? Math.max(0, Math.floor(params.offset)) : 0;
      const res = controller.historyArchive.readSource(sessionId, sourceId, offset);
      return {
        content: [{ type: "text", text: JSON.stringify(res) }],
        details: { ok: res.found },
      };
    },
  });

  registerGuardedTool(pi, {
    name: "sessionSearch",
    label: "Cross-Session Transcript Search",
    description:
      "Search across past App session files scoped strictly to the active workspace and tenant.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Keywords to search across past session logs" },
        limit: { type: "number", description: "Max matching sessions to return (default 8)" },
      },
      required: ["query"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const query = String(params.query ?? "").trim().toLowerCase();
      if (!query) return { content: [{ type: "text", text: JSON.stringify({ hits: [] }) }], details: { ok: true } };
      const limit = typeof params.limit === "number" && params.limit > 0 ? Math.min(params.limit, 25) : 8;
      const sessionsRoot = piSessionDir(activeCwd);
      if (!existsSync(sessionsRoot)) {
        return { content: [{ type: "text", text: JSON.stringify({ hits: [] }) }], details: { ok: true } };
      }

      const rawCtxTenant = (ctx as { tenantId?: unknown } | undefined)?.tenantId;
      const ctxTenantId = typeof rawCtxTenant === "string" && rawCtxTenant.trim() ? rawCtxTenant.trim() : undefined;
      const bridge = getWorkerMainBridge();
      const authTenantRaw = (bridge ? createWorkerCasdoorAuthAdapter(bridge) : casdoorAuth).status().tenantContext.activeTenantId;
      const authTenantId = typeof authTenantRaw === "string" && authTenantRaw.trim() ? authTenantRaw.trim() : undefined;
      const activeTenantId = ctxTenantId ?? authTenantId;
      const cfg = getAgentRuntimeConfig();

      const isSessionAuthorized = (fileName: string, raw: string): boolean => {
        const headerText = fileName.endsWith(".json") ? raw.trim() : raw.split(/\r?\n/, 1)[0]?.trim() ?? "";
        if (!headerText) return false;
        let parsed: unknown;
        try {
          parsed = JSON.parse(headerText);
        } catch {
          return false;
        }
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          return false;
        }
        const header = parsed as { cwd?: unknown; tenantId?: unknown };
        if (typeof header.cwd !== "string" || !header.cwd.trim() || !isWithinRoot(activeCwd, header.cwd)) {
          return false;
        }
        if (activeTenantId) {
          if (typeof header.tenantId !== "string" || !header.tenantId.trim()) {
            return false;
          }
          if (header.tenantId !== activeTenantId) {
            return false;
          }
        } else if (header.tenantId !== undefined && header.tenantId !== null) {
          if (typeof header.tenantId !== "string" || header.tenantId.trim().length > 0) {
            return false;
          }
        }
        return true;
      };

      const hits: Array<{ file: string; excerpt: string }> = [];
      const walk = async (dir: string): Promise<void> => {
        if (hits.length >= limit) return;
        const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
        for (const e of entries) {
          if (hits.length >= limit) break;
          const full = join(dir, e.name);
          if (e.isDirectory()) {
            await walk(full);
          } else if (e.isFile() && (e.name.endsWith(".json") || e.name.endsWith(".jsonl"))) {
            const info = await stat(full).catch(() => null);
            if (!info || info.size > 5 * 1024 * 1024) continue;
            const raw = await readFile(full, "utf8").catch(() => "");
            if (!raw || !isSessionAuthorized(e.name, raw)) continue;
            const idx = raw.toLowerCase().indexOf(query);
            if (idx >= 0) {
              const start = Math.max(0, idx - 160);
              const end = Math.min(raw.length, idx + 320);
              const rawExcerpt = raw.slice(start, end);
              const excerpt = cfg.secretScrubberEnabled
                ? scrubSecretsFromText(rawExcerpt, cfg.customSecretPatterns).text
                : rawExcerpt;
              hits.push({ file: e.name, excerpt });
            }
          }
        }
      };
      await walk(sessionsRoot);
      return { content: [{ type: "text", text: JSON.stringify({ hits }) }], details: { ok: true, count: hits.length } };
    },
  });

  registerGuardedTool(pi, {
    name: "inspectContextBreakdown",
    label: "Inspect Context Breakdown",
    description:
      "Report message counts, character totals, estimated tokens by role, and pinned-context size for the active session history.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {},
    },
    execute: async (_id, _params, _signal, _onUpdate, ctx) => {
      const controller = getBrainController();
      if (!controller) {
        return {
          content: [{ type: "text", text: JSON.stringify({ error: "brain_unavailable" }) }],
          isError: true,
          details: { ok: false },
        };
      }
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const sessionId = resolveSessionId(ctx);
      const entries = controller.historyArchive.list(sessionId);
      const messages = entries.map((entry) => ({
        role: entry.role,
        content: entry.text,
        timestamp: entry.timestamp,
      })) as never[];
      const pins = readCanonicalWorkspacePins(activeCwd);
      const report = computeContextBreakdown(messages, pins);
      return {
        content: [{ type: "text", text: JSON.stringify(report, null, 2) }],
        details: { ok: true, ...report },
      };
    },
  });

  registerGuardedTool(pi, {
    name: "multiPerspectiveReview",
    label: "Multi-Perspective Brain Review",
    description:
      "Run independent Architect, Security Red-Team, and Edge-Case critiques on a proposed plan/diff (`mode='perspectives'`), or ask for a second-opinion Oracle consultation when stuck (`mode='oracle'`).",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        subject: { type: "string", description: "Proposed code, diff, implementation plan, or dilemma/question" },
        context: { type: "string", description: "Optional constraints, approaches tried, or environment notes" },
        mode: {
          type: "string",
          enum: ["perspectives", "oracle"],
          description: "Review mode: 'perspectives' (3-way critique) or 'oracle' (single deep second opinion)",
        },
      },
      required: ["subject"],
    },
    execute: async (_id, params, signal) => {
      const controller = getBrainController();
      if (!controller) {
        return { content: [{ type: "text", text: JSON.stringify({ error: "brain_unavailable" }) }], isError: true, details: { ok: false } };
      }
      const mode = params.mode === "oracle" ? "oracle" : "perspectives";
      if (mode === "oracle") {
        const oracle = await controller.multiReviewer.consultOracle(
          String(params.subject ?? ""),
          typeof params.context === "string" ? params.context : undefined,
          signal,
        );
        return {
          content: [{ type: "text", text: JSON.stringify(oracle) }],
          details: { ok: true, mode: "oracle", overallVerdict: oracle.verdict },
        };
      }
      const report = await controller.multiReviewer.review(
        String(params.subject ?? ""),
        typeof params.context === "string" ? params.context : undefined,
        signal,
      );
      return {
        content: [{ type: "text", text: JSON.stringify(report) }],
        details: { ok: true, mode: "perspectives", overallVerdict: report.overallVerdict },
      };
    },
  });
}
