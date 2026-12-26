/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { getActiveEditorContext } from "../../../../../code/electronMain/host/context/envSnapshot";
import { getLiveTerminalStateSummary } from "../terminal/policy/terminalState";
import { registerGuardedTool } from "../common/toolSafety";

export function registerIdeWorkspaceTools(ninsorAgent: ExtensionAPI): void {
  registerGuardedTool(ninsorAgent, {
    name: "openEditors",
    label: "List open editors",
    description:
      "List currently open editor tabs in the IDE, showing active and unsaved/dirty status so the agent knows what files the user is viewing.",
    access: "readonly",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {},
    },
    execute: async () => {
      const ctx = getActiveEditorContext();
      const tabs = ctx.openTabs ?? [];
      if (tabs.length === 0 && !ctx.activeFile) {
        return {
          content: [{ type: "text", text: "No editors are currently open." }],
          details: { ok: true, count: 0, editors: [] },
        };
      }
      const list = tabs.length > 0
        ? tabs
        : [{ path: ctx.activeFile!, isActive: true, isDirty: false }];
      const lines = [`Open editors (${list.length}):`];
      for (const tab of list) {
        const flags: string[] = [];
        if (tab.isActive) flags.push("active");
        if (tab.isDirty) flags.push("unsaved changes");
        lines.push(`- ${tab.path}${flags.length > 0 ? ` (${flags.join(", ")})` : ""}`);
      }
      return {
        content: [{ type: "text", text: lines.join("\n") }],
        details: { ok: true, count: list.length, editors: list },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "searchResults",
    label: "Search view results",
    description: "Inspect recent search matches currently open in the IDE search view.",
    access: "readonly",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {},
    },
    execute: async () => {
      const summary = getActiveEditorContext().searchResultsSummary;
      return {
        content: [
          {
            type: "text",
            text: summary
              ? `Search view results:\n${summary}`
              : "No active search results recorded from the search panel.",
          },
        ],
        details: { ok: true, hasResults: Boolean(summary) },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "terminalSelection",
    label: "Active terminal selection",
    description: "Read the currently selected text inside the user's active IDE terminal.",
    access: "readonly",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {},
    },
    execute: async () => {
      const sel = getActiveEditorContext().terminalSelection;
      return {
        content: [
          {
            type: "text",
            text: sel ? `Terminal selection:\n${sel}` : "No text is currently selected in the terminal.",
          },
        ],
        details: { ok: true, hasSelection: Boolean(sel) },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "terminalLastCommand",
    label: "Last terminal command",
    description: "Read the most recent command run in the user's interactive IDE terminal along with recent output/status.",
    access: "readonly",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {},
    },
    execute: async () => {
      const editorLast = getActiveEditorContext().terminalLastCommand;
      const live = getLiveTerminalStateSummary().at(-1);
      const parts: string[] = [];
      if (editorLast) parts.push(`IDE active terminal last command: ${editorLast}`);
      if (live) {
        parts.push(
          `Managed shell (${live.id}): title=${live.title}, ${live.exited ? `exitCode=${live.exitCode ?? "?"}` : "running"}, cwd=${live.cwd}`,
        );
        if (live.lastLine) parts.push(`Latest line:\n${live.lastLine}`);
      }
      return {
        content: [{ type: "text", text: parts.join("\n\n") || "No recent terminal command recorded." }],
        details: { ok: true, hasCommand: parts.length > 0 },
      };
    },
  });
}
