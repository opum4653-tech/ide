/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerGuardedTool } from "../../tools/common/toolSafety";
import { runComputerUseTask, type ComputerUseRequest, type ComputerUseRunResult } from "./runner";

export const COMPUTER_USE_TOOL_NAME = "computerUse";

export type ComputerUseExecutor = (
  request: ComputerUseRequest,
  signal?: AbortSignal,
  onProgress?: (text: string) => void,
) => Promise<ComputerUseRunResult>;

export function registerComputerUseSubagent(
  ninsorAgent: ExtensionAPI,
  executor: ComputerUseExecutor = (req, signal, onProgress) => runComputerUseTask(req, signal, onProgress),
): void {
  registerGuardedTool(ninsorAgent, {
    name: "computerUse",
    label: "Universal Computer Use Subagent",
    description:
      "Delegate visual/GUI desktop workflows (observing live windows, Windows UI Automation controls, OCR, mouse/keyboard input, and verified step-by-step confirmation) to an isolated Computer Use specialist subagent. For pure web browsing inside Chrome/Chromium/Edge, prefer `externalBrowser`.",
    access: "exec",
    executionMode: "sequential",
    timeoutMs: 330_000,
    parameters: {
      type: "object",
      properties: {
        goal: {
          type: "string",
          description: "Concrete desktop objective to observe, execute atomically, and verify.",
        },
        windowTitle: {
          type: "string",
          description: "Optional target window title hint to focus/inspect.",
        },
        maxSteps: {
          type: "number",
          description: "Optional atomic UI action ceiling (default 12-24 depending on context window).",
        },
        preferBrowserDom: {
          type: "boolean",
          description: "Set true if target is strictly a web DOM workflow.",
        },
      },
      required: ["goal"],
    },
    execute: async (toolCallId, params, signal, onUpdate) => {
      const p = (params ?? {}) as Record<string, unknown>;
      const req: ComputerUseRequest = {
        goal: String(p.goal ?? ""),
        windowTitle: typeof p.windowTitle === "string" ? p.windowTitle : undefined,
        maxSteps: typeof p.maxSteps === "number" ? p.maxSteps : undefined,
        preferBrowserDom: p.preferBrowserDom === true,
        toolCallId: typeof toolCallId === "string" && toolCallId ? toolCallId : undefined,
      };
      const result = await executor(req, signal, (progressText) => {
        onUpdate?.({
          content: [{ type: "text", text: progressText }],
          details: { goal: req.goal, windowTitle: req.windowTitle },
        });
      });
      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        isError: !result.ok,
        details: result as unknown as Record<string, unknown>,
      };
    },
  });
}
