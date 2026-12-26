/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerGuardedTool } from "../../tools/common/toolSafety";
import { runChromeExtensionTask, type ChromeExtensionRequest, type ChromeExtensionResult } from "./extensionRunner";

export const CHROME_AGENT_TOOL_NAME = "chromeAgent";

export const CHROME_AGENT_TOOL_SPEC = {
  name: CHROME_AGENT_TOOL_NAME,
  label: "Chrome Extension Agent",
  description:
    "Launch real official Chromium (Playwright, --load-extension; falls back to installed Chrome) with an unpacked Chrome extension loaded, then autonomously inspect the manifest, open the popup/options pages, click/fill/evaluate in real pages, read console errors, and capture screenshots. Static inspection resolves relative HTML references (including ../ paths from nested popup pages), flags truly missing files, and flags scripts that exist but are not referenced in manifest.json. Use this for ALL Chrome extension loading and testing. It cannot be replaced by externalBrowser for unpacked-extension loading. If chromeAgent reports an error, fix the extensionPath/goal or report the exact chromeAgent error.",
  access: "exec" as const,
  executionMode: "sequential" as const,
  timeoutMs: 300_000,
  parameters: {
    type: "object",
    properties: {
      extensionPath: {
        type: "string",
        description: "Path to the unpacked extension folder containing manifest.json (workspace-relative or absolute).",
      },
      goal: {
        type: "string",
        description: "What to verify or review, e.g. 'Load the extension, open the popup on example.com, confirm the injected analyzer UI renders and has no console errors'.",
      },
      url: {
        type: "string",
        description: "Optional http(s) URL to open after the extension is loaded.",
      },
      captureFinalScreenshot: {
        type: "boolean",
        description: "Capture a final screenshot of the active page (default true).",
      },
    },
    required: ["extensionPath", "goal"],
  },
};

export type ChromeExtensionExecutor = (
  request: ChromeExtensionRequest,
  signal?: AbortSignal,
  onProgress?: (text: string) => void,
) => Promise<ChromeExtensionResult>;

export function registerChromeExtensionAgentTool(
  ninsorAgent: ExtensionAPI,
  executor: ChromeExtensionExecutor = (req, signal, onProgress) => runChromeExtensionTask(req, signal, onProgress),
): void {
  registerGuardedTool(ninsorAgent, {
    name: CHROME_AGENT_TOOL_SPEC.name,
    label: CHROME_AGENT_TOOL_SPEC.label,
    description: CHROME_AGENT_TOOL_SPEC.description,
    access: CHROME_AGENT_TOOL_SPEC.access,
    executionMode: CHROME_AGENT_TOOL_SPEC.executionMode,
    timeoutMs: CHROME_AGENT_TOOL_SPEC.timeoutMs,
    parameters: CHROME_AGENT_TOOL_SPEC.parameters,
    execute: async (_toolCallId, params, signal, onUpdate) => {
      const p = (params ?? {}) as Record<string, unknown>;
      const request: ChromeExtensionRequest = {
        extensionPath: String(p.extensionPath ?? ""),
        goal: String(p.goal ?? ""),
        url: typeof p.url === "string" ? p.url : undefined,
        captureFinalScreenshot: typeof p.captureFinalScreenshot === "boolean" ? p.captureFinalScreenshot : undefined,
      };
      const result = await executor(request, signal, (progressText) => {
        onUpdate?.({
          content: [{ type: "text", text: progressText }],
          details: { goal: request.goal, extensionPath: request.extensionPath },
        });
      });
      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        details: result as unknown as Record<string, unknown>,
      };
    },
  });
}
