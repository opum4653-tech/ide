/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerGuardedTool } from "../../extensions/toolSafety";
import { runBrowserSubagentTask, type BrowserSubagentRequest, type BrowserSubagentResult } from "./runner";

export const BROWSER_AGENT_TOOL_NAME = "browserAgent";

export const BROWSER_AGENT_TOOL_SPEC = {
  name: BROWSER_AGENT_TOOL_NAME,
  label: "Browser Sub-Agent",
  description:
    "Delegate any web browsing, UI interaction, DevTools debugging, responsive testing, performance/a11y/SEO auditing, or project review task to NinIDE's autonomous Chromium Browser Sub-Agent.",
  access: "exec" as const,
  executionMode: "sequential" as const,
  timeoutMs: 240_000,
  parameters: {
    type: "object",
    properties: {
      goal: {
        type: "string",
        description:
          "Detailed instruction for the Browser Sub-Agent (e.g. test login flow, inspect broken layout, capture console/network failures, or audit localhost:3000).",
      },
      url: {
        type: "string",
        description: "Optional http/https/localhost URL to open before starting.",
      },
      viewportPreset: {
        type: "string",
        enum: ["desktop", "laptop", "tablet", "mobile"],
        description: "Optional viewport preset to emulate.",
      },
      runAudit: {
        type: "boolean",
        description: "When true, automatically conclude with a full project review audit (runtime, HTTP, layout, a11y, perf, SEO).",
      },
      captureFinalScreenshot: {
        type: "boolean",
        description: "Capture a final verification screenshot (default true).",
      },
    },
    required: ["goal"],
  },
};

export type BrowserSubagentExecutor = (
  request: BrowserSubagentRequest,
  signal?: AbortSignal,
  onProgress?: (text: string) => void,
) => Promise<BrowserSubagentResult>;

export function registerBrowserAgentTool(
  pi: ExtensionAPI,
  executor: BrowserSubagentExecutor = (req, signal, onProgress) => runBrowserSubagentTask(req, signal, onProgress),
): void {
  registerGuardedTool(pi, {
    name: BROWSER_AGENT_TOOL_SPEC.name,
    label: BROWSER_AGENT_TOOL_SPEC.label,
    description: BROWSER_AGENT_TOOL_SPEC.description,
    access: BROWSER_AGENT_TOOL_SPEC.access,
    executionMode: BROWSER_AGENT_TOOL_SPEC.executionMode,
    timeoutMs: BROWSER_AGENT_TOOL_SPEC.timeoutMs,
    parameters: BROWSER_AGENT_TOOL_SPEC.parameters,
    execute: async (_toolCallId, params, signal, onUpdate) => {
      const p = (params ?? {}) as Record<string, unknown>;
      const req: BrowserSubagentRequest = {
        goal: String(p.goal ?? ""),
        url: typeof p.url === "string" ? p.url : undefined,
        viewportPreset:
          p.viewportPreset === "desktop" ||
          p.viewportPreset === "laptop" ||
          p.viewportPreset === "tablet" ||
          p.viewportPreset === "mobile"
            ? p.viewportPreset
            : undefined,
        runAudit: typeof p.runAudit === "boolean" ? p.runAudit : undefined,
        captureFinalScreenshot: typeof p.captureFinalScreenshot === "boolean" ? p.captureFinalScreenshot : undefined,
      };
      const result = await executor(req, signal, (progressText) => {
        onUpdate?.({
          content: [{ type: "text", text: progressText }],
          details: { goal: req.goal, url: req.url },
        });
      });
      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        details: result as unknown as Record<string, unknown>,
      };
    },
  });
}
