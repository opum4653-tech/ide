/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ToolInfo } from "@earendil-works/pi-coding-agent";
import { agentPermissionBridge } from "../../../../../code/electronMain/host/bridges/agentPermissionBridge";
import { registerGuardedTool } from "../common/toolSafety";
import {
  coreToolsForMode,
  DOMAIN_PACKS,
  filterToolsForMode,
  normalizeAgentMode,
  type AgentExecutionMode,
} from "./catalog";
import { classifyTurnIntent, pruneToolsForTurnIntent, type TurnIntent } from "../../../common/routerIntent";

const SYNONYM_MAP: Readonly<Record<string, readonly string[]>> = {
  image: ["viewimage", "screenshot", "png", "jpeg", "vision", "chart"],
  screenshot: ["viewimage", "browseragent", "image"],
  diff: ["comparefiles", "fsdiff", "scmchanges", "git_diff"],
  compare: ["comparefiles", "fsdiff"],
  symbol: ["workspacesymbols", "astdef", "astrefs", "astoutline"],
  notebook: ["notebooksummary", "notebookedit", "notebookcreate", "notebookruncell", "notebookcelloutput", "ipynb"],
  ipynb: ["notebooksummary", "notebookedit", "notebookcreate", "notebookruncell", "notebookcelloutput"],
  jupyter: ["notebooksummary", "notebookedit", "notebookcreate", "notebookruncell", "notebookcelloutput"],
  task: ["tasklist", "taskcreate", "taskrun", "taskoutput", "taskmanage"],
  watch: ["watchstart", "watchstatus", "watchstop", "bglogs"],
  monitor: ["watchstart", "watchstatus", "watchstop", "httpprobe", "bglogs"],
  pipeline: ["watchstart", "watchstatus", "watchstop", "gitremote", "githubrepo"],
  docker: ["watchstart", "watchstatus", "bgstart", "bglogs", "bash"],
  github: ["githubrepo", "gitremote"],
  remote: ["githubrepo", "gitremote"],
  question: ["askquestions"],
  ask: ["askquestions", "switchagent"],
  editor: ["openeditors"],
  tab: ["openeditors"],
  terminal: ["terminalselection", "terminallastcommand", "ptyspawn", "bgstart"],
  scaffold: ["projectsetupinfo", "newworkspace"],
  plugin: ["marketplacesearch", "plugininstall", "idecommand"],
  marketplace: ["marketplacesearch", "plugininstall"],
  mcp: ["marketplacesearch", "plugininstall", "mcplistresources", "mcpreadresource"],
  memory: ["memory", "memoryresolveuri", "memory_save", "memory_recall"],
  mkdir: ["dircreate"],
  folder: ["dircreate", "fstree"],
};

const STALE_EVICT_TURNS = (() => {
  const fromEnv = Number(process.env.NINIDE_TOOL_EVICT_TURNS);
  return Number.isFinite(fromEnv) && fromEnv >= 1 ? Math.round(fromEnv) : 16;
})();

export interface RouterState {
  activatedTools: Map<string, number>;
  lastMode: AgentExecutionMode;
  turnCount: number;
  lastAppliedKey: string;
}

function isMcpTool(tool: ToolInfo): boolean {
  const name = tool.name.toLowerCase();
  const desc = (tool.description ?? "").toLowerCase();
  return name.startsWith("mcp") || name.includes("__") || desc.includes("mcp");
}

export function scoreToolRelevance(tool: ToolInfo, query: string): number {
  const nameLower = tool.name.toLowerCase();
  const descLower = (tool.description ?? "").toLowerCase();
  const terms = query.toLowerCase().split(/[\s,/_-]+/).filter((t) => t.length > 1);
  if (terms.length === 0) return 1;

  let score = 0;
  for (const term of terms) {
    if (nameLower === term) score += 12;
    else if (nameLower.includes(term)) score += 6;
    if (descLower.includes(term)) score += 3;
    const aliases = SYNONYM_MAP[term];
    if (aliases && aliases.some((a) => nameLower.includes(a) || descLower.includes(a))) {
      score += 4;
    }
  }
  return score;
}

export function createRouterController(ninsorAgent: ExtensionAPI) {
  const state: RouterState = {
    activatedTools: new Map<string, number>(),
    lastMode: "agent",
    turnCount: 0,
    lastAppliedKey: "",
  };

  function safeAllTools(): ToolInfo[] {
    return typeof ninsorAgent.getAllTools === "function" ? ninsorAgent.getAllTools() : [];
  }

  function applyModeToolset(mode: AgentExecutionMode, intent: TurnIntent = "implement"): string[] {
    if (mode !== state.lastMode) {
      state.lastMode = mode;
    }
    const available = new Set(safeAllTools().map((t) => t.name));
    const core = pruneToolsForTurnIntent(filterToolsForMode(coreToolsForMode(mode), mode), mode, intent);
    const coreSet = new Set(core);
    // Keep core prefix stable and sort activated tail deterministically so KV caches stay warm.
    // Explicitly activated tools (via toolSearch or Pi transcript restore) are NEVER pruned by
    // turn-intent heuristics — only mode security filtering applies.
    const activatedTail = filterToolsForMode(
      [...state.activatedTools.keys()].filter((name) => !coreSet.has(name)).sort(),
      mode,
    );
    const merged = [...new Set([...core, ...activatedTail])];
    const valid = merged.filter((name) => available.size === 0 || available.has(name));
    const key = valid.join("\0");
    if (typeof ninsorAgent.setActiveTools === "function" && valid.length > 0 && key !== state.lastAppliedKey) {
      state.lastAppliedKey = key;
      ninsorAgent.setActiveTools(valid);
    }
    return valid;
  }

  function pruneStaleActivatedTools(force = false): number {
    let removed = 0;
    for (const [name, lastUsedTurn] of state.activatedTools) {
      if (force || state.turnCount - lastUsedTurn > STALE_EVICT_TURNS) {
        state.activatedTools.delete(name);
        removed += 1;
      }
    }
    if (removed > 0) applyModeToolset(state.lastMode);
    return removed;
  }

  async function readModeAndSync(promptText?: string): Promise<AgentExecutionMode> {
    let rawMode: unknown;
    try {
      rawMode = await agentPermissionBridge.readMode();
    } catch {
      rawMode = "agent";
    }
    const mode = normalizeAgentMode(rawMode);
    const intent = classifyTurnIntent(promptText, mode);
    applyModeToolset(mode, intent);
    return mode;
  }

  registerGuardedTool(ninsorAgent, {
    name: "toolSearch",
    label: "Search & activate specialized tools",
    description:
      "Search all specialized tools/packs (fs, ast, ide, git, terminal, toolchain, notebook, debug, browser, data, workflow, orchestration, web, memory, mcp) with keyword/synonym relevance and activate matches for the next turn.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Keyword, tool capability, or natural language need" },
        pack: {
          type: "string",
          description: "Optional pack name: fs, ast, ide, git, terminal, toolchain, notebook, debug, browser, data, workflow, orchestration, web, memory, mcp",
        },
        activate: { type: "boolean", description: "Activate matched tools immediately for the next turn (default true)" },
      },
    },
    execute: async (_id, params) => {
      const mode = await readModeAndSync();
      const query = typeof params.query === "string" ? params.query.trim() : "";
      const pack = typeof params.pack === "string" ? params.pack.trim().toLowerCase() : "";
      const shouldActivate = params.activate === undefined ? true : Boolean(params.activate);

      const all = safeAllTools();
      const packSet = pack && pack !== "mcp" && DOMAIN_PACKS[pack] ? new Set(DOMAIN_PACKS[pack]) : null;
      const scored = all
        .filter((tool) => {
          if (pack === "mcp" && !isMcpTool(tool)) return false;
          if (packSet && !packSet.has(tool.name)) return false;
          return true;
        })
        .map((tool) => ({ tool, score: query ? scoreToolRelevance(tool, query) : 1 }))
        .filter((item) => !query || item.score > 0)
        .sort((a, b) => b.score - a.score || a.tool.name.localeCompare(b.tool.name));

      const matches = scored.map((s) => s.tool);
      const topScore = scored[0]?.score ?? 0;
      const activationCandidates =
        !query && !pack
          ? []
          : query && topScore >= 6
            ? scored
                .filter((s) => s.score >= Math.max(3, Math.floor(topScore * 0.4)))
                .map((s) => s.tool.name)
            : matches.map((m) => m.name);
      const allowedForMode = filterToolsForMode([...new Set(activationCandidates)], mode);
      if (shouldActivate && allowedForMode.length > 0) {
        for (const name of allowedForMode) {
          state.activatedTools.set(name, state.turnCount);
        }
        applyModeToolset(mode);
      }

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                mode,
                availablePacks: Object.keys(DOMAIN_PACKS),
                matchedCount: matches.length,
                activated: shouldActivate ? allowedForMode : [],
                note: shouldActivate && allowedForMode.length > 0
                  ? "Activated tools are callable starting on the next assistant turn."
                  : undefined,
                tools: (!query && !pack ? [] : matches).map((t) => ({
                  name: t.name,
                  description: (t.description ?? "").slice(0, 140),
                })),
              },
              null,
              2,
            ),
          },
        ],
        details: { ok: true, mode, matchedCount: matches.length, activated: allowedForMode },
      };
    },
  });

  ninsorAgent.on("tool_call", (event) => {
    const toolName = String((event as { toolName?: string }).toolName ?? "");
    if (toolName && state.activatedTools.has(toolName)) {
      state.activatedTools.set(toolName, state.turnCount);
    }
  });

  ninsorAgent.on("session_start", async () => {
    state.activatedTools.clear();
    state.lastAppliedKey = "";
    // Preserve non-core tools restored by Pi's own transcript loader (`_restoreToolsFromTranscript`)
    // so resumed sessions never forget previously activated tools like `artWrite` or `git_diff`.
    const available = new Set(safeAllTools().map((t) => t.name));
    const core = new Set(coreToolsForMode(state.lastMode));
    const restored =
      typeof ninsorAgent.getActiveTools === "function" ? ninsorAgent.getActiveTools() : [];
    for (const name of restored) {
      if (!core.has(name) && (available.size === 0 || available.has(name))) {
        state.activatedTools.set(name, state.turnCount);
      }
    }
    await readModeAndSync();
  });

  ninsorAgent.on("session_compact", async () => {
    // Prune unused activated packs only at compaction boundaries to preserve active KV caches.
    pruneStaleActivatedTools(false);
  });

  ninsorAgent.on("before_agent_start", async (event) => {
    state.turnCount += 1;
    const promptText =
      event && typeof event === "object" && "prompt" in event && typeof (event as { prompt?: unknown }).prompt === "string"
        ? (event as { prompt: string }).prompt
        : undefined;
    await readModeAndSync(promptText);
    return undefined;
  });

  return { state, applyModeToolset, readModeAndSync, pruneStaleActivatedTools };
}
