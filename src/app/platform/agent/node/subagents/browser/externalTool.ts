/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerGuardedTool } from "../../tools/common/toolSafety";
import { runExternalBrowserTask, type ExternalBrowserRequest, type ExternalBrowserResult } from "./externalRunner";

export const EXTERNAL_BROWSER_TOOL_NAME = "externalBrowser";

export const EXTERNAL_BROWSER_TOOL_SPEC = {
  name: EXTERNAL_BROWSER_TOOL_NAME,
  label: "External Browser Agent",
  description:
    "Open a real Chromium/Chrome/Edge browser window through Playwright (no extension required) and autonomously complete web tasks in it: open/switch tabs, read the page snapshot with element refs, click, fill, select, press keys, scroll, wait, run JavaScript and take screenshots. The browser stays open after the task. This is the only web-browsing tool in NinIDE. If the browser fails to launch, report the exact error. Use chromeAgent only for unpacked extension testing.",
  access: "exec" as const,
  executionMode: "sequential" as const,
  timeoutMs: 300_000,
  parameters: {
    type: "object",
    properties: {
      goal: {
        type: "string",
        description:
          "Concrete task to complete in the external browser, e.g. 'Open the admin panel, log in with the saved test account and export the report'.",
      },
      url: {
        type: "string",
        description: "Optional http(s) URL to open in the external browser before starting.",
      },
      captureFinalScreenshot: {
        type: "boolean",
        description: "Capture a final screenshot of the active tab (default true).",
      },
    },
    required: ["goal"],
  },
};

export type ExternalBrowserExecutor = (
  request: ExternalBrowserRequest,
  signal?: AbortSignal,
  onProgress?: (text: string) => void,
) => Promise<ExternalBrowserResult>;

export function registerExternalBrowserAgentTool(
  ninsorAgent: ExtensionAPI,
  executor: ExternalBrowserExecutor = (req, signal, onProgress) => runExternalBrowserTask(req, signal, onProgress),
): void {
  registerGuardedTool(ninsorAgent, {
    name: EXTERNAL_BROWSER_TOOL_SPEC.name,
    label: EXTERNAL_BROWSER_TOOL_SPEC.label,
    description: EXTERNAL_BROWSER_TOOL_SPEC.description,
    access: EXTERNAL_BROWSER_TOOL_SPEC.access,
    executionMode: EXTERNAL_BROWSER_TOOL_SPEC.executionMode,
    timeoutMs: EXTERNAL_BROWSER_TOOL_SPEC.timeoutMs,
    parameters: EXTERNAL_BROWSER_TOOL_SPEC.parameters,
    execute: async (_toolCallId, params, signal, onUpdate) => {
      const p = (params ?? {}) as Record<string, unknown>;
      const request: ExternalBrowserRequest = {
        goal: String(p.goal ?? ""),
        url: typeof p.url === "string" ? p.url : undefined,
        captureFinalScreenshot: typeof p.captureFinalScreenshot === "boolean" ? p.captureFinalScreenshot : undefined,
      };
      const result = await executor(request, signal, (progressText) => {
        onUpdate?.({
          content: [{ type: "text", text: progressText }],
          details: { goal: request.goal, url: request.url },
        });
      });
      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        details: result as unknown as Record<string, unknown>,
      };
    },
  });
}
