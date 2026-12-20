/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { dispatchBrowserActionViaBridge } from "../../../../agentSlot/workerBridge";
import { BROWSER_TOOL_SPECS } from "./schemas";
import type { BrowserToolDispatcher } from "./registry";
import { runBrowserSubagentTask, BROWSER_AGENT_TOOL_SPEC, type BrowserSubagentExecutor } from "../../subagents/browser";

export interface BrowserMcpCapabilityEntry {
  id: string;
  description: string;
  inputSchema: Record<string, unknown>;
  invoke: (args: Record<string, unknown>) => Promise<Record<string, unknown>>;
}

export interface BrowserMcpExporter {
  packageId: string;
  capabilities: BrowserMcpCapabilityEntry[];
}

export function createBrowserMcpExporter(
  dispatcher: BrowserToolDispatcher = dispatchBrowserActionViaBridge,
  subagentExecutor: BrowserSubagentExecutor = (req) => runBrowserSubagentTask(req, undefined, undefined, { dispatcher }),
): BrowserMcpExporter {
  return {
    packageId: "app.browser",
    capabilities: [
      {
        id: BROWSER_AGENT_TOOL_SPEC.name,
        description: BROWSER_AGENT_TOOL_SPEC.description,
        inputSchema: BROWSER_AGENT_TOOL_SPEC.parameters as unknown as Record<string, unknown>,
        invoke: async (args) =>
          (await subagentExecutor({
            goal: String(args.goal ?? ""),
            url: typeof args.url === "string" ? args.url : undefined,
            viewportPreset:
              args.viewportPreset === "desktop" ||
              args.viewportPreset === "laptop" ||
              args.viewportPreset === "tablet" ||
              args.viewportPreset === "mobile"
                ? args.viewportPreset
                : undefined,
            runAudit: typeof args.runAudit === "boolean" ? args.runAudit : undefined,
            captureFinalScreenshot: typeof args.captureFinalScreenshot === "boolean" ? args.captureFinalScreenshot : undefined,
          })) as unknown as Record<string, unknown>,
      },
      ...BROWSER_TOOL_SPECS.map((spec) => ({
        id: spec.name,
        description: spec.description,
        inputSchema: spec.parameters as unknown as Record<string, unknown>,
        invoke: (args: Record<string, unknown>) => dispatcher(spec.name, args),
      })),
    ],
  };
}
