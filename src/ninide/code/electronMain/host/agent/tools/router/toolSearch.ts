/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ToolInfo } from "@earendil-works/pi-coding-agent";
import { agentPermissionBridge } from "../../../bridges/agentPermissionBridge";
import { registerGuardedTool } from "../toolSafety";
import {
  coreToolsForMode,
  DOMAIN_PACKS,
  filterToolsForMode,
  normalizeAgentMode,
  type AgentExecutionMode,
} from "./catalog";

export interface RouterState {
  activatedTools: Set<string>;
  lastMode: AgentExecutionMode;
}

export function createRouterController(pi: ExtensionAPI) {
  const state: RouterState = {
    activatedTools: new Set<string>(),
    lastMode: "agent",
  };

  function safeAllTools(): ToolInfo[] {
    return typeof pi.getAllTools === "function" ? pi.getAllTools() : [];
  }

  function applyModeToolset(mode: AgentExecutionMode): string[] {
    if (mode !== state.lastMode) {
      state.lastMode = mode;
    }
    const available = new Set(safeAllTools().map((t) => t.name));
    const core = coreToolsForMode(mode);
    const merged = filterToolsForMode([...core, ...state.activatedTools], mode);
    const valid = [...new Set(merged)].filter((name) => available.size === 0 || available.has(name));
    if (typeof pi.setActiveTools === "function" && valid.length > 0) {
      pi.setActiveTools(valid);
    }
    return valid;
  }

  async function readModeAndSync(): Promise<AgentExecutionMode> {
    let rawMode: unknown;
    try {
      rawMode = await agentPermissionBridge.readMode();
    } catch {
      rawMode = "agent";
    }
    const mode = normalizeAgentMode(rawMode);
    applyModeToolset(mode);
    return mode;
  }

  registerGuardedTool(pi, {
    name: "toolSearch",
    label: "Search & activate specialized tools",
    description:
      "Search all available specialized agent tools/packs (fs, ast, git, terminal, toolchain, debug, browser, data, workflow, orchestration, web, memory, mcp) and dynamically activate matching tools for the next turn.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Keyword or capability description to search for" },
        pack: {
          type: "string",
          description: "Optional pack name: fs, ast, git, terminal, toolchain, debug, browser, data, workflow, orchestration, web, memory, mcp",
        },
        activate: { type: "boolean", description: "Activate matched tools immediately for the next turn (default true)" },
      },
    },
    execute: async (_id, params) => {
      const mode = await readModeAndSync();
      const query = typeof params.query === "string" ? params.query.trim().toLowerCase() : "";
      const pack = typeof params.pack === "string" ? params.pack.trim().toLowerCase() : "";
      const shouldActivate = params.activate === undefined ? true : Boolean(params.activate);

      const all = safeAllTools();
      const packSet = pack && DOMAIN_PACKS[pack] ? new Set(DOMAIN_PACKS[pack]) : null;
      const matches = all.filter((tool) => {
        if (pack === "mcp" && !tool.name.startsWith("mcp")) return false;
        if (packSet && !packSet.has(tool.name)) return false;
        if (!query) return true;
        return (
          tool.name.toLowerCase().includes(query) ||
          (tool.description ?? "").toLowerCase().includes(query)
        );
      });

      const candidateNames = matches.map((m) => m.name).slice(0, 25);
      const allowedForMode = filterToolsForMode(candidateNames, mode);
      if (shouldActivate) {
        for (const name of allowedForMode) state.activatedTools.add(name);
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
                tools: matches.slice(0, 25).map((t) => ({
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

  pi.on("session_start", async () => {
    await readModeAndSync();
  });

  pi.on("before_agent_start", async () => {
    await readModeAndSync();
    return undefined;
  });

  return { state, applyModeToolset, readModeAndSync };
}
