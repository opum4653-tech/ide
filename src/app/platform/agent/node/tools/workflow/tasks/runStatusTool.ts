/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from ByteDance DeerFlow (`deerflow/tools/builtins/inspect_run_status_tool.py`):
 *  Copyright (c) 2025 ByteDance Ltd. and/or its affiliates — MIT License.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { getBrainController } from "../../../brain";
import { registerGuardedTool } from "../../common/toolSafety";

export function registerRunStatusTool(ninsorAgent: ExtensionAPI): void {
  registerGuardedTool(ninsorAgent, {
    name: "inspectRunStatus",
    label: "Inspect Run Status",
    description:
      "Return content-free run telemetry counters: receipts recorded, subagent delegation counts, active notes, and context usage.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {},
    },
    execute: async (_id, _params, _signal, _onUpdate, ctx) => {
      const controller = getBrainController();
      const c = ctx as {
        sessionManager?: { getSessionId?: () => string };
        sessionId?: string;
        getContextUsage?: () => { tokens?: number; contextWindow?: number; percent?: number } | undefined;
      } | undefined;
      const resolvedSession = c?.sessionManager?.getSessionId?.() ?? c?.sessionId;
      const sessionId = typeof resolvedSession === "string" && resolvedSession.trim() ? resolvedSession.trim() : "default";
      const usage = c?.getContextUsage?.();

      const snapshot = {
        sessionId,
        contextUsage: usage ?? null,
        receiptsCount: controller ? controller.toolReceipts.getReceipts(sessionId).length : 0,
        taskNotesCount: controller ? controller.taskNotes.getNotes(sessionId).length : 0,
        delegations: controller ? controller.delegationLedger.summary(sessionId) : null,
      };

      return {
        content: [{ type: "text", text: JSON.stringify(snapshot) }],
        details: { ok: true },
      };
    },
  });
}
