/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { pluginSnapshot } from "../../../../../code/electronMain/host/plugins/pluginState";
import { registerGuardedTool } from "../common/toolSafety";

const SAFE_READONLY_IDE_ACTIONS = new Set([
  "workbench.listCommands",
  "workbench.getWorkspaceState",
  "workbench.plugins.list",
]);

export function registerIdeCommandAndPluginTools(ninsorAgent: ExtensionAPI): void {
  registerGuardedTool(ninsorAgent, {
    name: "ideCommand",
    label: "Run allowlisted IDE command",
    description:
      "Execute an explicitly allowlisted read-only IDE diagnostic or state inspection command (Copilot run_vscode_command equivalent).",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        commandId: {
          type: "string",
          enum: ["workbench.listCommands", "workbench.getWorkspaceState", "workbench.plugins.list"],
          description: "Allowlisted command ID",
        },
      },
      required: ["commandId"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const commandId = String(params.commandId ?? "").trim();
      if (!SAFE_READONLY_IDE_ACTIONS.has(commandId)) {
        throw new Error(`Command '${commandId}' is not on the allowlist. Allowed: ${[...SAFE_READONLY_IDE_ACTIONS].join(", ")}`);
      }
      if (commandId === "workbench.listCommands") {
        return {
          content: [{ type: "text", text: `Allowlisted commands: ${[...SAFE_READONLY_IDE_ACTIONS].join(", ")}` }],
          details: { ok: true, commands: [...SAFE_READONLY_IDE_ACTIONS] },
        };
      }
      if (commandId === "workbench.plugins.list") {
        const snap = await pluginSnapshot().catch(() => null);
        const packages = snap?.packages ?? [];
        return {
          content: [{ type: "text", text: JSON.stringify(packages, null, 2) }],
          details: { ok: true, count: packages.length },
        };
      }
      const activeCwd = (ctx as { cwd?: string } | undefined)?.cwd || "";
      return {
        content: [{ type: "text", text: JSON.stringify({ cwd: activeCwd, platform: process.platform }, null, 2) }],
        details: { ok: true, cwd: activeCwd },
      };
    },
  });
}
