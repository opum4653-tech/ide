/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { getBrainController } from "../../brain";
import { resolveActiveCwd, resolveToolPath } from "../../tools/fs/workspace/paths";
import { registerGuardedTool } from "../../tools/common/toolSafety";
import { buildSubagentFirewallDigest } from "../common/contextFirewall";
import { runExecutionSubagentCommands } from "./runner";

/**
 * Mirrors VS Code Copilot Chat `ExecutionSubagentTool` & `ExecutionSubagentPrompt`:
 * executes command sequences cleanly and returns compact `<final_answer>` digests so verbose
 * build/test logs do not bloat the main conversation context window.
 */
export function registerExecutionSubagent(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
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
    execute: async (toolCallId, params, signal, _onUpdate, ctx) => {
      const cwd = resolveToolPath(resolveActiveCwd(baseCwd, ctx), params.cwd);
      const list = Array.isArray(params.commands)
        ? params.commands.map((c) => String(c))
        : typeof params.command === "string" && params.command.trim()
          ? [params.command]
          : [];
      if (list.length === 0) throw new Error("'command' or 'commands' is required.");

      const sessionId = (ctx as { sessionManager?: { getSessionId?: () => string }; sessionId?: string } | undefined)?.sessionManager?.getSessionId?.()
        ?? (ctx as { sessionId?: string } | undefined)?.sessionId
        ?? "default";
      const controller = getBrainController();
      const ledgerId = `exec:${sessionId}:${toolCallId}:${Date.now().toString(36)}`;
      controller?.delegationLedger.start({ id: ledgerId, sessionId, role: "executor", goal: list.join("; ") });
      try {
        const res = await runExecutionSubagentCommands(cwd, list, 120_000, signal);
        controller?.delegationLedger.finish(ledgerId, { status: res.ok ? "completed" : "failed" });
        const digest = buildSubagentFirewallDigest({
          taskId: ledgerId,
          sessionId,
          role: "executor",
          status: res.ok ? "completed" : "failed",
          outcome: res.digest,
          verificationResult: `${res.steps.length} command step(s), ok=${res.ok}`,
        });
        return {
          content: [{ type: "text", text: res.digest }],
          isError: !res.ok,
          details: { ok: res.ok, firewallDigest: digest, steps: res.steps },
        };
      } catch (err) {
        controller?.delegationLedger.finish(ledgerId, {
          status: "failed",
          error: err instanceof Error ? err.message : String(err),
        });
        throw err;
      }
    },
  });
}
