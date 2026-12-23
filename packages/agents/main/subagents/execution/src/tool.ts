/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { resolveActiveCwd, resolveToolPath } from "../../../../tools/src/fs/workspace/paths";
import { registerGuardedTool } from "../../../../tools/src/common/toolSafety";
import { runExecutionSubagentCommands } from "./runner";

/**
 * Mirrors VS Code Copilot Chat `ExecutionSubagentTool` & `ExecutionSubagentPrompt`:
 * executes command sequences cleanly and returns compact `<final_answer>` digests so verbose
 * build/test logs do not bloat the main conversation context window.
 */
export function registerExecutionSubagent(pi: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(pi, {
    name: "executionSubagent",
    label: "Condensed terminal execution subagent",
    description:
      "Execute one or more sequential shell/build/test commands and return a condensed <final_answer> digest highlighting exit codes, test summaries, and error lines.",
    access: "exec",
    timeoutMs: 180_000,
    parameters: {
      type: "object",
      properties: {
        commands: {
          type: "array",
          items: { type: "string" },
          description: "Ordered list of commands to run sequentially (stops on first non-zero exit)",
        },
        command: {
          type: "string",
          description: "Single command to run if commands array is not provided",
        },
        cwd: {
          type: "string",
          description: "Optional working directory (defaults to workspace root)",
        },
      },
    },
    execute: async (_id, params, signal, _onUpdate, ctx) => {
      const cwd = resolveToolPath(resolveActiveCwd(baseCwd, ctx), params.cwd);
      const list = Array.isArray(params.commands)
        ? params.commands.map((c) => String(c))
        : typeof params.command === "string" && params.command.trim()
          ? [params.command]
          : [];
      if (list.length === 0) throw new Error("'command' or 'commands' is required.");

      const res = await runExecutionSubagentCommands(cwd, list, 120_000, signal);
      return {
        content: [{ type: "text", text: res.digest }],
        isError: !res.ok,
        details: { ok: res.ok, steps: res.steps },
      };
    },
  });
}
