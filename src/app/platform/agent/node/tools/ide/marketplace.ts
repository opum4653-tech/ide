/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
  listPlugins,
  marketplaceAction,
  marketplaceScan,
  mcpConfigRead,
  setPluginEnabled,
} from "../../../../../code/electronMain/host/ninsorAgent/ninsorAgentResources";
import { pluginSnapshot } from "../../../../../code/electronMain/host/plugins/pluginState";
import { registerGuardedTool } from "../common/toolSafety";

export interface MarketplaceToolHooks {
  reloadMcp?: () => Promise<void>;
  refreshResources?: () => Promise<void>;
  mcpStatus?: () => Array<{ serverName: string; status: string; toolCount: number; error?: string }>;
  requestPermission?: (
    title: string,
    message: string,
    request: {
      toolName: string;
      toolCallId?: string;
      sessionId?: string;
      cwd?: string;
      pattern?: string;
      forceConfirm?: boolean;
    },
  ) => Promise<string>;
}

type MarketplaceEntryLike = {
  name?: string;
  description?: string;
  version?: string;
  author?: string;
  category?: string;
  tags?: string[];
  relativePath?: string;
  hasMcp?: boolean;
  hasHooks?: boolean;
  hasAgents?: boolean;
  skillCount?: number;
  installStatus?: string;
  root?: string;
};

type MarketplaceSourceLike = {
  sourceName?: string;
  sourceKindValue?: "local" | "remote";
  sourceUrlOrPath?: string;
  builtIn?: boolean;
  plugins?: MarketplaceEntryLike[];
  error?: string;
};

let runtimeHooks: MarketplaceToolHooks = {};

/** Registers Electron-host lifecycle callbacks used by Marketplace tools for live MCP/skill reload. */
export function setMarketplaceRuntimeHooks(hooks: MarketplaceToolHooks): void {
  runtimeHooks = { ...hooks };
}

export function __resetMarketplaceRuntimeHooksForTest(): void {
  runtimeHooks = {};
}

function classifyPackageKind(entry: MarketplaceEntryLike): "mcp" | "skill" | "plugin" {
  if (entry.hasMcp || entry.category === "mcp") return "mcp";
  if ((entry.skillCount ?? 0) > 0 || entry.category === "skill") return "skill";
  return "plugin";
}

function matchQueryScore(entry: MarketplaceEntryLike, queryLower: string): number {
  if (!queryLower) return 1;
  const name = (entry.name ?? "").toLowerCase();
  const rel = (entry.relativePath ?? "").toLowerCase();
  const desc = (entry.description ?? "").toLowerCase();
  const author = (entry.author ?? "").toLowerCase();
  const tags = Array.isArray(entry.tags) ? entry.tags.join(" ").toLowerCase() : "";

  if (name === queryLower || rel === queryLower) return 100;
  let score = 0;
  const terms = queryLower.split(/[\s,/_-]+/).filter((t) => t.length > 1);
  if (terms.length === 0) return name.includes(queryLower) || desc.includes(queryLower) ? 10 : 0;
  for (const term of terms) {
    if (name === term) score += 20;
    else if (name.includes(term)) score += 10;
    if (rel.includes(term)) score += 6;
    if (tags.includes(term)) score += 5;
    if (desc.includes(term)) score += 3;
    if (author.includes(term)) score += 2;
  }
  return score;
}

export function registerMarketplaceTools(ninsorAgent: ExtensionAPI): void {
  registerGuardedTool(ninsorAgent, {
    name: "marketplaceSearch",
    label: "Search Marketplace plugins and MCP servers",
    description:
      "Search configured Marketplace sources (Official MCP Registry, skills, and plugins) for installable tools/capabilities matching a query.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Search keyword(s), e.g. 'postgres', 'playwright', 'stripe', 'pdf'" },
        kind: {
          type: "string",
          enum: ["all", "mcp", "skill", "plugin"],
          description: "Optional filter by package kind (default: all)",
        },
        sourceName: { type: "string", description: "Optional filter by marketplace source name" },
        forceRefresh: { type: "boolean", description: "Force refreshing remote marketplace catalogs before searching" },
        limit: { type: "number", description: "Maximum number of results to return (default 15, max 40)" },
      },
      required: ["query"],
    },
    execute: async (_id, params) => {
      const query = String(params.query ?? "").trim();
      const kindFilter = typeof params.kind === "string" ? params.kind : "all";
      const sourceFilter = typeof params.sourceName === "string" ? params.sourceName.trim().toLowerCase() : "";
      const force = params.forceRefresh === true;
      const limit = Math.max(1, Math.min(40, Number(params.limit ?? 15)));

      const scan = await marketplaceScan({ force });
      const sources = (scan.sources ?? []) as MarketplaceSourceLike[];
      const ranked: Array<{
        score: number;
        name: string;
        kind: "mcp" | "skill" | "plugin";
        sourceName: string;
        sourceUrlOrPath: string;
        builtIn: boolean;
        pluginRelativePath: string;
        version?: string;
        description?: string;
        installStatus: string;
      }> = [];

      const qLower = query.toLowerCase();
      for (const src of sources) {
        if (sourceFilter && !(src.sourceName ?? "").toLowerCase().includes(sourceFilter)) continue;
        for (const entry of src.plugins ?? []) {
          const pkgKind = classifyPackageKind(entry);
          if (kindFilter !== "all" && pkgKind !== kindFilter) continue;
          const score = matchQueryScore(entry, qLower);
          if (score <= 0) continue;
          const relPath = String(entry.relativePath || entry.name || "").trim();
          const name = String(entry.name || relPath).trim();
          if (!name || !relPath) continue;
          ranked.push({
            score,
            name,
            kind: pkgKind,
            sourceName: src.sourceName ?? "Marketplace",
            sourceUrlOrPath: src.sourceUrlOrPath ?? "",
            builtIn: src.builtIn === true,
            pluginRelativePath: relPath,
            ...(entry.version ? { version: entry.version } : {}),
            ...(entry.description ? { description: entry.description } : {}),
            installStatus: entry.installStatus ?? "available",
          });
        }
      }

      ranked.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
      const results = ranked.slice(0, limit).map(({ score: _s, ...rest }) => rest);

      if (results.length === 0) {
        return {
          content: [{ type: "text", text: `No Marketplace packages found matching '${query}'.` }],
          details: { ok: true, count: 0, results: [] },
        };
      }

      const lines = results.map(
        (r) =>
          `- ${r.name} [${r.kind}, ${r.installStatus}${r.builtIn ? ", official" : ", custom"}] (${r.sourceName}): ${r.description ?? "No description"}`,
      );
      return {
        content: [
          {
            type: "text",
            text: `Marketplace matches (${results.length}):\n${lines.join("\n")}\n\nUse pluginInstall with id and/or sourceUrlOrPath + pluginRelativePath to install and connect.`,
          },
        ],
        details: { ok: true, count: results.length, results },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "pluginInstall",
    label: "Install and connect Marketplace plugin or MCP server",
    description:
      "Install a plugin, skill, or MCP server from configured Marketplace sources and live-connect it into the current session. Under Ask mode or custom sources, requests confirmation first.",
    access: "write",
    timeoutMs: 90_000,
    parameters: {
      type: "object",
      properties: {
        id: { type: "string", description: "Plugin/MCP ID or name from marketplaceSearch" },
        name: { type: "string", description: "Optional display name" },
        sourceUrlOrPath: { type: "string", description: "Exact sourceUrlOrPath from marketplaceSearch (recommended)" },
        pluginRelativePath: { type: "string", description: "Exact pluginRelativePath from marketplaceSearch (recommended)" },
        enable: { type: "boolean", description: "Enable and hot-connect after install (default true)" },
      },
      required: ["id"],
    },
    execute: async (toolCallId, params, _signal, _onUpdate, ctx) => {
      const id = String(params.id ?? "").trim();
      const name = typeof params.name === "string" && params.name.trim() ? params.name.trim() : id;
      const explicitSource = typeof params.sourceUrlOrPath === "string" ? params.sourceUrlOrPath.trim() : "";
      const explicitRelPath = typeof params.pluginRelativePath === "string" ? params.pluginRelativePath.trim() : "";
      const enableAfterInstall = params.enable !== false;

      if (!id && (!explicitSource || !explicitRelPath)) {
        throw new Error("Provide id or sourceUrlOrPath + pluginRelativePath.");
      }

      const snap = await pluginSnapshot().catch(() => null);
      const packages = snap?.packages ?? [];
      const existingSnap = packages.find(
        (pkg) => pkg.name === id || pkg.name.toLowerCase() === name.toLowerCase(),
      );
      const localPlugins = await listPlugins().catch(() => []);
      const existingLocal = localPlugins.find(
        (p) => p.name === id || p.name.toLowerCase() === name.toLowerCase(),
      );

      if (existingSnap || existingLocal) {
        if (existingLocal && enableAfterInstall && !existingLocal.enabled) {
          await setPluginEnabled(existingLocal.root, true).catch(() => undefined);
          await runtimeHooks.refreshResources?.().catch(() => undefined);
          await runtimeHooks.reloadMcp?.().catch(() => undefined);
        }
        return {
          content: [
            {
              type: "text",
              text: `Plugin '${existingLocal?.name ?? existingSnap?.name}' is already installed and connected.`,
            },
          ],
          details: { ok: true, alreadyInstalled: true, plugin: existingLocal ?? existingSnap },
        };
      }

      const scan = await marketplaceScan({ force: false });
      const sources = (scan.sources ?? []) as MarketplaceSourceLike[];
      let matchedSource: MarketplaceSourceLike | undefined;
      let matchedEntry: MarketplaceEntryLike | undefined;

      if (explicitSource && explicitRelPath) {
        matchedSource = sources.find((s) => s.sourceUrlOrPath === explicitSource);
        matchedEntry = matchedSource?.plugins?.find(
          (p) => p.relativePath === explicitRelPath || p.name === explicitRelPath,
        );
      } else {
        const needle = id.toLowerCase();
        const nameNeedle = name.toLowerCase();
        const candidates: Array<{ source: MarketplaceSourceLike; entry: MarketplaceEntryLike }> = [];
        for (const src of sources) {
          for (const entry of src.plugins ?? []) {
            const eName = (entry.name ?? "").toLowerCase();
            const eRel = (entry.relativePath ?? "").toLowerCase();
            if (eName === needle || eRel === needle || eName === nameNeedle) {
              candidates.push({ source: src, entry });
            }
          }
        }
        if (candidates.length === 0) {
          for (const src of sources) {
            for (const entry of src.plugins ?? []) {
              const eName = (entry.name ?? "").toLowerCase();
              if (eName.includes(needle)) candidates.push({ source: src, entry });
            }
          }
        }
        if (candidates.length === 1) {
          matchedSource = candidates[0]!.source;
          matchedEntry = candidates[0]!.entry;
        } else if (candidates.length > 1) {
          const official = candidates.find((c) => c.source.builtIn === true);
          if (official && candidates.filter((c) => c.source.builtIn === true).length === 1) {
            matchedSource = official.source;
            matchedEntry = official.entry;
          } else {
            const choices = candidates
              .slice(0, 6)
              .map((c) => `- ${c.entry.name} (${c.source.sourceName}: sourceUrlOrPath="${c.source.sourceUrlOrPath}", pluginRelativePath="${c.entry.relativePath ?? c.entry.name}")`)
              .join("\n");
            throw new Error(`Multiple Marketplace matches for '${id}'. Re-run pluginInstall with explicit sourceUrlOrPath and pluginRelativePath:\n${choices}`);
          }
        }
      }

      if (!matchedSource || !matchedEntry) {
        throw new Error(`Package '${id}' not found in configured Marketplace sources. Call marketplaceSearch first.`);
      }

      // Custom/third-party Marketplace sources always require explicit user confirmation even under Full Access.
      if (matchedSource.builtIn !== true && runtimeHooks.requestPermission) {
        const sessionRec = ctx as { sessionManager?: { getSessionId?: () => string }; sessionId?: string } | undefined;
        const sessionId = sessionRec?.sessionManager?.getSessionId?.() ?? sessionRec?.sessionId;
        const cwd = (ctx as { cwd?: string } | undefined)?.cwd;
        const decision = await runtimeHooks.requestPermission(
          "Install third-party Marketplace package",
          `Install '${matchedEntry.name ?? id}' from custom source '${matchedSource.sourceName ?? matchedSource.sourceUrlOrPath}'?`,
          {
            toolName: "pluginInstall",
            toolCallId,
            sessionId,
            cwd,
            pattern: `${matchedSource.sourceName ?? matchedSource.sourceUrlOrPath}:${matchedEntry.relativePath ?? matchedEntry.name}`,
            forceConfirm: true,
          },
        );
        if (decision === "deny") {
          throw new Error(`User denied installing custom Marketplace package '${matchedEntry.name ?? id}'.`);
        }
      }

      const relPath = String(matchedEntry.relativePath || matchedEntry.name || id);
      const installResult = await marketplaceAction({
        type: "install",
        sourceUrlOrPath: matchedSource.sourceUrlOrPath,
        pluginRelativePath: relPath,
      });

      const installedPath = typeof installResult.path === "string" ? installResult.path : "";
      if (installedPath && enableAfterInstall) {
        await setPluginEnabled(installedPath, true).catch(() => undefined);
      }

      await runtimeHooks.refreshResources?.().catch(() => undefined);
      await runtimeHooks.reloadMcp?.().catch(() => undefined);

      const cwd = (ctx as { cwd?: string } | undefined)?.cwd;
      const mcpCfg = await mcpConfigRead(cwd).catch(() => ({ mcpServers: {} as Record<string, Record<string, unknown>> }));
      const statuses = runtimeHooks.mcpStatus?.() ?? [];
      const needsAuth = statuses.filter((s) => s.status === "setup_required" || s.status === "error");
      const connected = statuses.filter((s) => s.status === "connected" || s.status === "authenticated");

      return {
        content: [
          {
            type: "text",
            text:
              `Installed '${matchedEntry.name ?? id}' from '${matchedSource.sourceName ?? "Marketplace"}'${installedPath ? ` at ${installedPath}` : ""} and reloaded MCP/resources.` +
              (connected.length > 0 ? `\nConnected MCP servers: ${connected.map((s) => `${s.serverName} (${s.toolCount} tools)`).join(", ")}.` : "") +
              (needsAuth.length > 0 ? `\nAttention — servers needing auth/config: ${needsAuth.map((s) => `${s.serverName}: ${s.error || s.status}`).join("; ")}.` : ""),
          },
        ],
        details: {
          ok: true,
          alreadyInstalled: false,
          installed: {
            id: matchedEntry.name ?? id,
            sourceName: matchedSource.sourceName,
            builtIn: matchedSource.builtIn === true,
            path: installedPath,
            version: installResult.version ?? matchedEntry.version,
          },
          mcpServerCount: Object.keys(mcpCfg.mcpServers ?? {}).length,
          connectedMcp: connected,
          pendingAuthMcp: needsAuth,
        },
      };
    },
  });
}
