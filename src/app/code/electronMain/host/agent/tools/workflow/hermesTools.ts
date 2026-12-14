/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Nous Research Hermes Agent (`agent/context_pin.py`, `tools/session_search_tool.py`, `tools/kanban_tools.py`):
 *  Copyright (c) 2025 Nous Research — MIT License.
 *--------------------------------------------------------------------------------------------*/

import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { casdoorAuth } from "../../../../casdoor/casdoorAuth";
import { getBrainController } from "../../brain";
import { computeContextBreakdown, readCanonicalWorkspacePins } from "../../brain/memory/contextPin";
import { getAgentRuntimeConfig } from "../../mainAgent/core/agentRuntimeConfig";
import { piSessionDir } from "../../mainAgent/core/hostPaths";
import { isWithinRoot, resolveToolPath } from "../fs/paths";
import { scrubSecretsFromText } from "../guard/secretScrubber";
import { registerGuardedTool } from "../toolSafety";

export interface KanbanCard {
  id: string;
  title: string;
  column: "backlog" | "in_progress" | "review" | "done" | "blocked";
  priority: "low" | "medium" | "high";
  notes?: string;
  updatedAt: string;
}

export function registerHermesParityTools(pi: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(pi, {
    name: "inspectContextBreakdown",
    label: "Inspect Context Breakdown",
    description: "Inspect token/character breakdown across message roles and pinned context entries.",
    access: "readonly",
    parameters: { type: "object", properties: {} },
    execute: async (_id, _params, _signal, _onUpdate, ctx) => {
      const c = ctx as { messages?: unknown[] } | undefined;
      const pinned = readCanonicalWorkspacePins(baseCwd);
      const msgs = Array.isArray(c?.messages) ? (c.messages as never[]) : [];
      const report = computeContextBreakdown(msgs, pinned);
      return { content: [{ type: "text", text: JSON.stringify(report) }], details: { ok: true } };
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
      const query = String(params.query ?? "").trim().toLowerCase();
      if (!query) return { content: [{ type: "text", text: JSON.stringify({ hits: [] }) }], details: { ok: true } };
      const limit = typeof params.limit === "number" && params.limit > 0 ? Math.min(params.limit, 25) : 8;
      const sessionsRoot = piSessionDir(baseCwd);
      if (!existsSync(sessionsRoot)) {
        return { content: [{ type: "text", text: JSON.stringify({ hits: [] }) }], details: { ok: true } };
      }

      const rawCtxTenant = (ctx as { tenantId?: unknown } | undefined)?.tenantId;
      const ctxTenantId = typeof rawCtxTenant === "string" && rawCtxTenant.trim() ? rawCtxTenant.trim() : undefined;
      const authTenantRaw = casdoorAuth.status().tenantContext.activeTenantId;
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
        if (typeof header.cwd !== "string" || !header.cwd.trim() || !isWithinRoot(baseCwd, header.cwd)) {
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
    name: "kanbanManage",
    label: "Manage Workspace Kanban Board",
    description:
      "Manage a durable workspace kanban board ('.app/kanban/board.json') with columns: backlog, in_progress, review, done, blocked.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "create", "move", "delete"] },
        id: { type: "string" },
        title: { type: "string" },
        column: { type: "string", enum: ["backlog", "in_progress", "review", "done", "blocked"] },
        priority: { type: "string", enum: ["low", "medium", "high"] },
        notes: { type: "string" },
      },
      required: ["action"],
    },
    execute: async (_id, params) => {
      const boardDir = resolveToolPath(baseCwd, ".app/kanban");
      const boardFile = resolveToolPath(baseCwd, ".app/kanban/board.json");
      let cards: KanbanCard[] = [];
      if (existsSync(boardFile)) {
        try {
          cards = JSON.parse(await readFile(boardFile, "utf8")) as KanbanCard[];
        } catch {
          cards = [];
        }
      }

      const action = String(params.action ?? "list");
      if (action === "list") {
        return { content: [{ type: "text", text: JSON.stringify({ cards }) }], details: { ok: true, count: cards.length } };
      }

      await mkdir(boardDir, { recursive: true });
      if (action === "create") {
        const card: KanbanCard = {
          id: `card_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          title: String(params.title ?? "Untitled"),
          column: (params.column as KanbanCard["column"]) ?? "backlog",
          priority: (params.priority as KanbanCard["priority"]) ?? "medium",
          ...(typeof params.notes === "string" ? { notes: params.notes } : {}),
          updatedAt: new Date().toISOString(),
        };
        cards.push(card);
        await writeFile(boardFile, JSON.stringify(cards, null, 2), "utf8");
        return { content: [{ type: "text", text: JSON.stringify({ ok: true, card }) }], details: { ok: true } };
      }

      const id = String(params.id ?? "");
      if (action === "move") {
        const card = cards.find((c) => c.id === id);
        if (!card) throw new Error(`Kanban card not found: ${id}`);
        if (params.column) card.column = params.column as KanbanCard["column"];
        if (params.notes) card.notes = String(params.notes);
        card.updatedAt = new Date().toISOString();
        await writeFile(boardFile, JSON.stringify(cards, null, 2), "utf8");
        return { content: [{ type: "text", text: JSON.stringify({ ok: true, card }) }], details: { ok: true } };
      }

      if (action === "delete") {
        const next = cards.filter((c) => c.id !== id);
        await writeFile(boardFile, JSON.stringify(next, null, 2), "utf8");
        return { content: [{ type: "text", text: JSON.stringify({ ok: true, deleted: next.length < cards.length }) }], details: { ok: true } };
      }

      throw new Error(`Unsupported kanbanManage action: ${action}`);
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
        return { content: [{ type: "text", text: JSON.stringify({ error: "brain_unavailable" }) }], details: { ok: false } };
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
