/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { getAgentRuntimeConfig } from "../../mainAgent/core/agentRuntimeConfig";
import { registerGuardedTool } from "../toolSafety";
import { dispatchBrowserActionViaBridge } from "../../../../agentSlot/workerBridge";
import { BROWSER_TOOL_SPECS } from "./schemas";

export type BrowserToolDispatcher = (actionName: string, params: Record<string, unknown>) => Promise<Record<string, unknown>>;

export function registerUnifiedBrowserTools(
  pi: ExtensionAPI,
  dispatcher: BrowserToolDispatcher = dispatchBrowserActionViaBridge,
): void {
  for (const spec of BROWSER_TOOL_SPECS) {
    registerGuardedTool(pi, {
      name: spec.name,
      label: spec.label,
      description: spec.description,
      access: spec.access,
      executionMode: spec.executionMode,
      ...(spec.timeoutMs ? { timeoutMs: spec.timeoutMs } : {}),
      parameters: spec.parameters,
      execute: async (_id, params) => {
        const cfg = getAgentRuntimeConfig();
        if (cfg.browserProtection || cfg.browserAutomationMode === "off") {
          throw new Error("Browser tools are blocked by Browser Protection settings (Settings -> Browser & Network).");
        }
        const result = await dispatcher(spec.name, (params ?? {}) as Record<string, unknown>);
        return {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
          details: result,
        };
      },
    });
  }
}
