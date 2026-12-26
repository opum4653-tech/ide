/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { resolveActiveCwd } from "../../fs/workspace/paths";
import { registerGuardedTool } from "../../common/toolSafety";
import { getWorkingMemorySnapshot } from "../../../../../../code/electronMain/host/context/sessionTracker";
import { getLiveTerminalStateSummary } from "../../terminal/policy/terminalState";

export interface ParsedTestFailure {
  suite?: string;
  message: string;
  location?: string;
}

/**
 * Extracts structured failing test cases + file:line frames from Vitest / Jest / Node / Cargo output
 * (mirrors VS Code Copilot Chat `TestFailureTool`).
 */
export function parseTestFailuresFromLog(raw: string): ParsedTestFailure[] {
  if (!raw.trim()) return [];
  const lines = raw.split(/\r?\n/);
  const failures: ParsedTestFailure[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    const failMatch = /^\s*(?:FAIL|×|✕|FAILED)\s+(.+)$/.exec(line);
    if (failMatch) {
      const lookahead = lines.slice(i + 1, i + 7).join("\n");
      const locMatch = /([^\s():]+\.(?:ts|tsx|js|jsx|py|rs)):(\d+)(?::\d+)?/.exec(lookahead);
      failures.push({
        suite: failMatch[1]!.trim(),
        message: lookahead.trim().slice(0, 400) || line.trim(),
        ...(locMatch ? { location: `${locMatch[1]}:${locMatch[2]}` } : {}),
      });
    }
  }
  return failures.slice(0, 20);
}

export function registerTestFailureTool(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "testFailure",
    label: "Inspect recent test failures",
    description:
      "Extract structured failing test suites, error assertions, and file:line stack locations from recent test logs or terminal buffers.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        logText: { type: "string", description: "Optional raw test output to parse directly" },
      },
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      if (typeof params.logText === "string" && params.logText.trim()) {
        const parsed = parseTestFailuresFromLog(params.logText);
        return {
          content: [{ type: "text", text: JSON.stringify({ count: parsed.length, failures: parsed }, null, 2) }],
          details: { ok: true, count: parsed.length, failures: parsed },
        };
      }

      const mem = getWorkingMemorySnapshot(activeCwd);
      const terms = getLiveTerminalStateSummary();
      const workflowLog = join(activeCwd, ".app", "workflow", "lastTestOutput.log");
      const fileLog = existsSync(workflowLog) ? await readFile(workflowLog, "utf8").catch(() => "") : "";

      const combined = [
        fileLog,
        ...mem.recentFailures.map((f) => `${f.tool}: ${f.summary}`),
        ...terms.map((t) => t.lastLine),
      ]
        .filter(Boolean)
        .join("\n");

      const failures = parseTestFailuresFromLog(combined);
      return {
        content: [
          {
            type: "text",
            text:
              failures.length > 0
                ? JSON.stringify({ count: failures.length, failures }, null, 2)
                : mem.recentFailures.length > 0
                  ? JSON.stringify({ count: mem.recentFailures.length, failures: mem.recentFailures }, null, 2)
                  : "No test failures recorded in the active session. Run `testRun` or `executionSubagent` to execute tests.",
          },
        ],
        details: { ok: true, count: failures.length || mem.recentFailures.length },
      };
    },
  });
}
